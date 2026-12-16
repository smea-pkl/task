package models

import "time"

// Bet menyimpan riwayat taruhan pengguna.
type Bet struct {
	ID           uint   `gorm:"primaryKey"`
	UserID       uint   `gorm:"index;not null"`
	Game         string `gorm:"not null"` // nama game, mis. "coinflip"
	Choice       string `gorm:"not null"` // pilihan pemain, mis. "gambar"/"angka"
	Amount       int64  `gorm:"not null"` // nominal taruhan
	Result       string `gorm:"not null"` // "menang" atau "kalah"
	Payout       int64  `gorm:"not null"` // selisih saldo (positif=menang, negatif=kalah)
	BalanceAfter int64  `gorm:"not null"` // saldo setelah taruhan
	Multiplier   int32  `gorm:"not null;default:2"` // multiplier taruhan (1=1.5x,2=2.0x,3=3.0x)
	CreatedAt    time.Time
}
