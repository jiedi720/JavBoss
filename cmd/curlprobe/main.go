package main

import (
	"context"
	"fmt"
	"os"
	"strings"

	"javboss/internal/util/curlfetch"
)

func main() {
	fmt.Println("available:", curlfetch.Available())
	body, status, err := curlfetch.Fetch(context.Background(), "https://www.avbase.net/talents/NAOMI")
	fmt.Println("probe")
	fmt.Printf("status=%d len=%d err=%v\n", status, len(body), err)
	fmt.Println("has 生年月日:", strings.Contains(string(body), "生年月日"))
	os.Exit(0)
}
