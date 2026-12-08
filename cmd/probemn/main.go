package main

import (
	"context"
	"fmt"
	"os"
	"time"

	"javboss/internal/jav/scrape"
	"javboss/internal/util"
)

func main() {
	name := "みなみ羽琉"
	if len(os.Args) > 1 {
		name = os.Args[1]
	}
	// Mirror what the server does at startup: read the saved proxy settings.
	if len(os.Args) > 3 {
		util.SetProxyFromStrings(os.Args[2], os.Args[3])
	}
	fmt.Println("proxy:", util.ProxyURL())
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	start := time.Now()
	info, err := scrape.LookupActressByJapaneseName(ctx, name, scrape.ProviderMinnanoAV)
	elapsed := time.Since(start)
	fmt.Println("elapsed:", elapsed)
	if err != nil {
		fmt.Println("ERR:", err)
		return
	}
	fmt.Printf("info: name=%s roman=%s height=%d bust=%d waist=%d hips=%d cup=%d birth=%d aliases=%v url=%s\n",
		info.JapaneseName, info.RomanName, info.HeightCM, info.Bust, info.Waist, info.Hips, info.Cup, info.BirthDate, info.Aliases, info.ProfileURL)
}
