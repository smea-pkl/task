package main

import (
	"bufio"
	"fmt"
	"net"
	"os"
	"time"
)

func main() {
	// 1. Mulai mendengarkan koneksi TCP di port 8080
	listener, err := net.DialTimeout("tcp", "192.168.1.253:8080", 5 * time.Second)
	if err != nil {
		fmt.Println("Gagal membuat server:", err)
		os.Exit(1)
	}
	defer listener.Close()

	fmt.Println("Server TCP berjalan di port 8080...")

	reader := bufio.NewReader(listener)

	for {
		response, err := reader.ReadString('\n')
		if err != nil {
			fmt.Println("Koneksi terputus:", err)
			break
		}

		fmt.Println("Pesan diterima dari server:", response)
	}
}

// func handleClient(conn net.Conn) {
// 	defer conn.Close()
// 	fmt.Println("Klien terhubung:", conn.RemoteAddr().String())

// 	// Baca pesan dari klien
// 	pesan, err := bufio.NewReader(conn).ReadString('\n')
// 	if err != nil {
// 		fmt.Println("Koneksi terputus:", err)
// 		return
// 	}

// 	fmt.Print("Pesan diterima: ", pesan)

// 	// Kirim balasan ke klien
// 	conn.Write([]byte("Pesan diterima oleh server!\n"))
// }
