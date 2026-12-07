//go:build wireinject

package main

import "github.com/google/wire"

func InitializeServer() (*UserServer, error) {
	wire.Build(
		ProvideDB,
		NewConfig,
		NewUserServer,
	)
	return nil, nil
}