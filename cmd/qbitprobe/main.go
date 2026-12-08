package main

import (
	"context"
	"fmt"
	"os"

	"javboss/internal/qbit"
)

func main() {
	_, ok := qbit.LoadConfig()
	if !ok {
		fmt.Println("qbit not configured")
		os.Exit(1)
	}
	err := qbit.DeleteTorrent(context.Background(), "0000000000000000000000000000000000000000", false)
	fmt.Printf("delete(no-op hash) -> %v\n", err)
}
