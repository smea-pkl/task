package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"math/rand/v2"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"pkl/backend/database"
	usersv1 "pkl/backend/gen/pkl/users/v1"
	"pkl/backend/models"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/reflection"
	"google.golang.org/grpc/status"
	"gorm.io/gorm"
)

// Aturan taruhan coin flip.
const (
	// minBet = nominal taruhan terkecil (dalam poin).
	minBet = 10
	// winNumerator/winDenominator = 1.9 (payout kemenangan).
	// Selisih dari 2x (0.1x) menjadi margin bandar.
	winNumerator   = 19
	winDenominator = 10
)

// UserServer mengimplementasikan pkl.users.v1.UserService.
type UserServer struct {
	usersv1.UnimplementedUserServiceServer
	db     *gorm.DB
	jwtCfg Config
}

// Login memvalidasi kredensial pengguna terhadap database.
func (s *UserServer) Login(ctx context.Context, req *usersv1.LoginRequest) (*usersv1.LoginResponse, error) {
	var user models.User
	if err := s.db.Where("username = ? AND password = ?", req.Username, req.Password).First(&user).Error; err != nil {
		return nil, status.Errorf(codes.Unauthenticated, "username atau password salah")
	}

	token, err := s.jwtCfg.Generate(user.ID, user.Username)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "gagal membuat token: %v", err)
	}

	return &usersv1.LoginResponse{Token: token}, nil
}

// Register mendaftarkan pengguna baru dan menyimpannya ke database.
func (s *UserServer) Register(ctx context.Context, req *usersv1.RegisterRequest) (*usersv1.RegisterResponse, error) {
	var existing models.User
	if err := s.db.Where("username = ?", req.Username).First(&existing).Error; err == nil {
		return nil, status.Errorf(codes.AlreadyExists, "username '%s' sudah terdaftar", req.Username)
	}

	user := models.User{
		Nama:     req.Nama,
		Username: req.Username,
		Password: req.Password,
		Balance:  1000, // saldo awal koin virtual
	}
	if err := s.db.Create(&user).Error; err != nil {
		return nil, status.Errorf(codes.Internal, "gagal menyimpan pengguna: %v", err)
	}

	return &usersv1.RegisterResponse{
		Nama:     req.Nama,
		Username: req.Username,
	}, nil
}

// GetProfile mengambil data profil dari database (bukan dari token).
// Data user tetap diambil dari DB supaya potensi existing data tetap bisa
// dicentang/diubah (mis. nama, saldo), sementara keamanan dijamin JWT.
func (s *UserServer) GetProfile(ctx context.Context, req *usersv1.GetProfileRequest) (*usersv1.GetProfileResponse, error) {
	claims, ok := ctx.Value(claimsKey{}).(*Claims)
	if !ok || claims == nil {
		return nil, status.Errorf(codes.Unauthenticated, "token tidak valid")
	}

	var user models.User
	if err := s.db.Where("id = ?", claims.UserID).First(&user).Error; err != nil {
		return nil, status.Errorf(codes.NotFound, "user tidak ditemukan")
	}

	return &usersv1.GetProfileResponse{
		UserId:   uint32(user.ID),
		Nama:     user.Nama,
		Username: user.Username,
	}, nil
}

// claimsFromContext mengambil claims JWT yang sudah divalidasi interceptor.
func claimsFromContext(ctx context.Context) (*Claims, error) {
	claims, ok := ctx.Value(claimsKey{}).(*Claims)
	if !ok || claims == nil {
		return nil, status.Errorf(codes.Unauthenticated, "token tidak valid")
	}
	return claims, nil
}

// PlaceBet memproses taruhan coin flip.
// Aturan: menang -> saldo bertambah 1.9x nominal taruhan;
// kalah -> saldo berkurang 1x nominal taruhan.
// Selisih dari 2x (0.1x) menjadi margin bandar.
func (s *UserServer) PlaceBet(ctx context.Context, req *usersv1.PlaceBetRequest) (*usersv1.PlaceBetResponse, error) {
	claims, err := claimsFromContext(ctx)
	if err != nil {
		return nil, err
	}

	amount := req.Amount
	if amount < minBet {
		return nil, status.Errorf(codes.InvalidArgument, "minimal taruhan %d poin", minBet)
	}

	var user models.User
	if err := s.db.First(&user, claims.UserID).Error; err != nil {
		return nil, status.Errorf(codes.NotFound, "user tidak ditemukan")
	}
	if user.Balance < amount {
		return nil, status.Errorf(codes.FailedPrecondition, "saldo tidak cukup")
	}

	win := rand.IntN(2) == 0

	result := "kalah"
	var payout int64 = -amount
	if win {
		result = "menang"
		payout = amount * winNumerator / winDenominator
	}

	user.Balance += payout
	if err := s.db.Save(&user).Error; err != nil {
		return nil, status.Errorf(codes.Internal, "gagal memperbarui saldo: %v", err)
	}

	bet := models.Bet{
		UserID:       user.ID,
		Game:         req.Game,
		Choice:       req.Choice,
		Amount:       amount,
		Result:       result,
		Payout:       payout,
		BalanceAfter: user.Balance,
	}
	if err := s.db.Create(&bet).Error; err != nil {
		return nil, status.Errorf(codes.Internal, "gagal menyimpan riwayat taruhan: %v", err)
	}

	return &usersv1.PlaceBetResponse{
		Result:  result,
		Payout:  payout,
		Balance: user.Balance,
	}, nil
}

// GetBalance mengembalikan saldo milik user pada token.
func (s *UserServer) GetBalance(ctx context.Context, req *usersv1.GetBalanceRequest) (*usersv1.GetBalanceResponse, error) {
	claims, err := claimsFromContext(ctx)
	if err != nil {
		return nil, err
	}

	var user models.User
	if err := s.db.First(&user, claims.UserID).Error; err != nil {
		return nil, status.Errorf(codes.NotFound, "user tidak ditemukan")
	}

	return &usersv1.GetBalanceResponse{Balance: user.Balance}, nil
}

// GetHistory mengembalikan riwayat taruhan user (terbaru lebih dulu).
func (s *UserServer) GetHistory(ctx context.Context, req *usersv1.GetHistoryRequest) (*usersv1.GetHistoryResponse, error) {
	claims, err := claimsFromContext(ctx)
	if err != nil {
		return nil, err
	}

	var bets []models.Bet
	if err := s.db.Where("user_id = ?", claims.UserID).Order("created_at DESC").Find(&bets).Error; err != nil {
		return nil, status.Errorf(codes.Internal, "gagal memuat riwayat: %v", err)
	}

	resp := &usersv1.GetHistoryResponse{}
	for _, b := range bets {
		resp.Bets = append(resp.Bets, &usersv1.Bet{
			Id:           uint32(b.ID),
			UserId:       uint32(b.UserID),
			Game:         b.Game,
			Choice:       b.Choice,
			Amount:       b.Amount,
			Result:       b.Result,
			Payout:       b.Payout,
			BalanceAfter: b.BalanceAfter,
			CreatedAt:    b.CreatedAt.Format(time.RFC3339),
		})
	}
	return resp, nil
}

// loadDotEnv membaca file .env (jika ada) dan mengisi environment variable
// yang belum diset. Mencoba beberapa lokasi karena working directory bisa
// berbeda (project root atau cmd/server).
func loadDotEnv() {
	for _, path := range []string{".env", "../../.env", "../.env"} {
		data, err := os.ReadFile(path)
		if err != nil {
			continue
		}
		for _, line := range strings.Split(string(data), "\n") {
			line = strings.TrimSpace(line)
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			line = strings.TrimPrefix(line, "export ")
			parts := strings.SplitN(line, "=", 2)
			if len(parts) != 2 {
				continue
			}
			key := strings.TrimSpace(parts[0])
			val := strings.Trim(strings.TrimSpace(parts[1]), `"'`)
			if os.Getenv(key) == "" {
				_ = os.Setenv(key, val)
			}
		}
	}
}

func main() {
	loadDotEnv()

	dbFile := os.Getenv("DATABASE_FILE")
	if dbFile == "" {
		dbFile = "../../app.db"
	}

	db, err := database.Init(dbFile)
	if err != nil {
		log.Fatalf("gagal membuka database: %v", err)
	}

	jwtCfg := NewConfig()
	log.Printf("jwt: issuer=%s ttl=%s", jwtCfg.Issuer, jwtCfg.TTL)

	srv := &UserServer{db: db, jwtCfg: jwtCfg}

	listener, err := net.Listen("tcp", ":50051")
	if err != nil {
		panic(err)
	}

	grpcServer := grpc.NewServer()

	// Registrasikan service gRPC menggunakan helper yang di-generate.
	usersv1.RegisterUserServiceServer(grpcServer, srv)

	reflection.Register(grpcServer)

	fmt.Println("Jalan")

	// Server HTTP/Connect (frontend @connectrpc/connect-web)
	go func() {
		if err := startConnectServer(srv, ":8080"); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Printf("connect server: %v", err)
		}
	}()

	if err := grpcServer.Serve(listener); err != nil {
		panic(err)
	}
}
