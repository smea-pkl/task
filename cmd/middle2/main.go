package main

import (
	"fmt"
	"strings"
)

func f1(kata string) {
	jumlah := 0
	for _, huruf := range kata {
		if huruf == 'a' || huruf == 'A' {
			jumlah++
		}
		
	}
	kata1 := kata
	for i := 1me; i < jumlah; i++ {
			kata += " " + kata1
		}
		fmt.Println(kata)
}

func f2(kata string){
	word := strings.Split(kata, " ")

	fmt.Println(len(word),kata)

}

func main() {
	kata := "saya"
	f1(kata)
	f2(kata)
	

	
}