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

	usersv1 "pkl/backend/gen/pkl/users/v1"
	"pkl/backend/models"

	"golang.org/x/crypto/bcrypt"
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
	// winNum/winDen = rasio payout kemenangan (1.9x) terhadap taruhan efektif.
	// Selisih dari 2x (0.1x) menjadi margin bandar.
	winNum   = 19
	winDen   = 10
	// multiplierTenths memetakan enum multiplier ke faktor taruhan (dalam 1/10).
	// 1.5x -> 15, 2.0x -> 20, 3.0x -> 30. Faktor ini SKALAKAN NOMINAL TARUHAN,
	// bukan rasio payout. Contoh: 100 dengan 2x -> taruhan efektif 200.
)

// multiplierTenths mengembalikan faktor pengali taruhan (dalam 1/10).
// UNSPECIFIED -> 20 (2.0x).
func multiplierTenths(m usersv1.BetMultiplier) int64 {
	switch m {
	case usersv1.BetMultiplier_MULTIPLIER_1_5:
		return 15
	case usersv1.BetMultiplier_MULTIPLIER_3_0:
		return 30
	case usersv1.BetMultiplier_MULTIPLIER_2_0:
		return 20
	default:
		return 20
	}
}


// effectiveMultiplier menormalkan multiplier (UNSPECIFIED -> 2.0x) untuk response.
func effectiveMultiplier(m usersv1.BetMultiplier) usersv1.BetMultiplier {
	switch m {
	case usersv1.BetMultiplier_MULTIPLIER_1_5,
		usersv1.BetMultiplier_MULTIPLIER_2_0,
		usersv1.BetMultiplier_MULTIPLIER_3_0:
		return m
	default:
		return usersv1.BetMultiplier_MULTIPLIER_2_0
	}
}

// UserServer mengimplementasikan pkl.users.v1.UserService.
type UserServer struct {
	usersv1.UnimplementedUserServiceServer
	db     *gorm.DB
	jwtCfg Config
}

// Login memvalidasi kredensial pengguna terhadap database.
// Password disimpan sebagai bcrypt hash. Untuk kompatibilitas data lama
// (plaintext), kalau hash gagal tapi password cocok plaintext, otomatis di-upgrade.
func (s *UserServer) Login(ctx context.Context, req *usersv1.LoginRequest) (*usersv1.LoginResponse, error) {
	var user models.User
	if err := s.db.Where("username = ?", req.Username).First(&user).Error; err != nil {
		return nil, status.Errorf(codes.Unauthenticated, "username atau password salah")
	}
	if err := bcrypt.CompareHashAndPassword([]byte(user.Password), []byte(req.Password)); err != nil {
		// Legacy: password belum ter-hash (data lama). Coba plaintext lalu upgrade.
		if user.Password == req.Password {
			hashed, herr := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
			if herr != nil {
				return nil, status.Errorf(codes.Internal, "gagal meng-hash password: %v", herr)
			}
			user.Password = string(hashed)
			if saveErr := s.db.Save(&user).Error; saveErr != nil {
				return nil, status.Errorf(codes.Internal, "gagal upgrade password: %v", saveErr)
			}
		} else {
			return nil, status.Errorf(codes.Unauthenticated, "username atau password salah")
		}
	}

	token, err := s.jwtCfg.Generate(user.ID, user.Username)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "gagal membuat token: %v", err)
	}

	return &usersv1.LoginResponse{Token: token}, nil
}

// Register mendaftarkan pengguna baru dan menyimpannya ke database.
// Password di-hash dengan bcrypt sebelum disimpan (tidak disimpan plaintext).
func (s *UserServer) Register(ctx context.Context, req *usersv1.RegisterRequest) (*usersv1.RegisterResponse, error) {
	hashed, err := bcrypt.GenerateFromPassword([]byte(req.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "gagal meng-hash password: %v", err)
	}

	var existing models.User
	if err := s.db.Where("username = ?", req.Username).First(&existing).Error; err == nil {
		return nil, status.Errorf(codes.AlreadyExists, "username '%s' sudah terdaftar", req.Username)
	}

	user := models.User{
		Nama:     req.Nama,
		Username: req.Username,
		Password: string(hashed),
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
// Aturan: multiplier men-SKALAKAN nominal taruhan (100 dengan 2x -> taruhan efektif 200).
// Kemenangan: +1.9x taruhan efektif; kalah: -1x taruhan efektif.
// Peluang menang tetap 50/50 (coin flip).
func (s *UserServer) PlaceBet(ctx context.Context, req *usersv1.PlaceBetRequest) (*usersv1.PlaceBetResponse, error) {
	claims, err := claimsFromContext(ctx)
	if err != nil {
		return nil, err
	}

	// Multiplier SKALAKAN nominal taruhan (bukan payout). 100 dengan 2x -> 200.
	effMult := effectiveMultiplier(req.Multiplier)
	betAmount := req.Amount * multiplierTenths(effMult) / 10
	if betAmount < minBet {
		return nil, status.Errorf(codes.InvalidArgument, "minimal taruhan %d poin", minBet)
	}

	win := rand.IntN(2) == 0
	// delta = selisih SALDO: menang +1.9x taruhan, kalah -1x taruhan.
	delta := int64(-betAmount) // kalah
	if win {
		delta = betAmount * winNum / winDen // menang: +1.9x taruhan
	}
	result := "kalah"
	if win {
		result = "menang"
	}

	// Transaksi atomik: satu UPDATE dengan guard saldo (balance >= taruhan)
	// mencegah race condition/double-spend saat taruhan bersamaan.

	var newBalance int64
	var user models.User
	err = s.db.Transaction(func(tx *gorm.DB) error {
		// Atomik: gagal (RowsAffected=0) jika saldo < taruhan atau user tak ada.
		upd := tx.Model(&models.User{}).
			Where("id = ? AND balance >= ?", claims.UserID, betAmount).
			Update("balance", gorm.Expr("balance + ?", delta))
		if upd.Error != nil {
			return upd.Error
		}
		if upd.RowsAffected == 0 {
			return status.Error(codes.FailedPrecondition, "saldo tidak cukup")
		}
		if err := tx.First(&user, claims.UserID).Error; err != nil {
			return err
		}
		newBalance = user.Balance

		bet := models.Bet{
			UserID:       user.ID,
			Game:         req.Game,
			Choice:       req.Choice,
			Amount:       betAmount,
			Result:       result,
			Payout:       delta,
			BalanceAfter: newBalance,
			Multiplier:   int32(effMult),
		}
		return tx.Create(&bet).Error
	})
	if err != nil {
		return nil, status.Errorf(codes.Internal, "gagal memproses taruhan: %v", err)
	}

	return &usersv1.PlaceBetResponse{
		Result:     result,
		Payout:     delta,
		Balance:    newBalance,
		Multiplier: effMult,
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

	srv, err := InitializeServer()
	if err != nil {
		log.Fatalf("gagal inisialisasi server: %v", err)
	}

	log.Printf("jwt: issuer=%s ttl=%s", srv.jwtCfg.Issuer, srv.jwtCfg.TTL)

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
