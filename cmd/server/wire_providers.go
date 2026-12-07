package main

import (
	"os"

	"pkl/backend/database"
	"gorm.io/gorm"
)

// ProvideDB: dibuka Wire untuk inject *gorm.DB
func ProvideDB() (*gorm.DB, error) {
	dbFile := os.Getenv("DATABASE_FILE")
	if dbFile == "" {
		dbFile = "../../app.db"
	}
	return database.Init(dbFile)
}

// NewUserServer: constructor untuk Wire
func NewUserServer(db *gorm.DB, jwtCfg Config) *UserServer {
	return &UserServer{db: db, jwtCfg: jwtCfg}
}