package main

import (
	"fmt"
	"strings"
)

func jumlahHurufA(kata string) {
	jumlah := 0
	
	for _, huruf := range kata {
		if huruf == 'a' || huruf == 'A' {
			jumlah++
		}
	}
	fmt.Printf("Jumlah huruf a: %d\n", jumlah)
}

func jumlahkata(kata string) {
	total := strings.Split(kata, " ")
	fmt.Println("jumlah kata : ",len(total)) 
}

func badWord(kata string) {
	count := 0
	jumlah1 := strings.Split(kata, " ")
	for _,v := range jumlah1 {
		// 	count++
		// }lah1 {
		// if v == "saya" || v == "aku" {
		// 	count++
		// }
		switch v {
		case "saya":
			count++
		case "aku":
			count++
		}
	}
	
	fmt.Println("jumlah kata saya dan aku : ", count)
}

func unique(kata string) {
	seen := make(map[rune]bool)

	for _, v := range kata {

		if !seen[v] {	
			seen[v] = true
		}
	}

	fmt.Println("Total unix : ", len(seen))
}


func main() {
	kata := "Lorem ipsum dolor sit amet "
	jumlahHurufA(kata)

	jumlahkata(kata)

	badWord(kata)

	unique(kata)
}
