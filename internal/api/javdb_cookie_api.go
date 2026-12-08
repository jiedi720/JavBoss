package api

import (
	"context"
	"io"
	"net/http"
	"strings"
	"time"

	dbpkg "javboss/internal/db"
	"javboss/internal/jav/scrape"

	"github.com/gin-gonic/gin"
)

// POST /jav/javdb-cookie/test runs one real javdb search with the supplied (or
// saved) cookie and reports whether javdb accepted it.
func testJavDBCookie(c *gin.Context) {
	var req struct {
		Cookie string `json:"cookie"`
	}
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 16384)
	if err := c.ShouldBindJSON(&req); err != nil && err != io.EOF {
		respondLocalizedError(c, http.StatusBadRequest, "测试请求无效", "Invalid test request")
		return
	}
	cookie := strings.TrimSpace(req.Cookie)
	if cookie == "" {
		cfg, err := dbpkg.Default().ListConfig(c.Request.Context())
		if err != nil {
			respondLocalizedError(c, http.StatusInternalServerError, "读取配置失败", "Failed to load settings")
			return
		}
		cookie = strings.TrimSpace(cfg["javdb_cookie"])
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 25*time.Second)
	defer cancel()
	result := scrape.CheckJavDBCookie(ctx, cookie)

	valid := result.Error == "" && result.HTTPStatus == http.StatusOK && !result.Login && result.LoggedIn
	messageCN, messageEN := "Cookie 有效：javdb 已识别登录状态", "The cookie works: javdb recognised the signed-in session"
	switch {
	case result.Error != "":
		messageCN, messageEN = "请求 javdb 失败："+result.Error, "Request to javdb failed: "+result.Error
	case result.HTTPStatus != http.StatusOK:
		messageCN = "javdb 返回 HTTP " + http.StatusText(result.HTTPStatus)
		messageEN = "javdb returned HTTP " + http.StatusText(result.HTTPStatus)
		valid = false
	case result.Login && result.Configured:
		messageCN = "Cookie 无效或已过期：javdb 仍然返回登录页"
		messageEN = "The cookie is invalid or expired: javdb still served its login page"
	case result.Configured && !result.LoggedIn:
		messageCN = "Cookie 无效：javdb 没识别到登录状态（页面仍是未登录）"
		messageEN = "The cookie is invalid: javdb did not recognise a signed-in session"
	case result.Login && !result.Configured:
		messageCN = "没有保存 Cookie，且当前匿名访问被 javdb 跳到登录页"
		messageEN = "No cookie saved, and anonymous access is currently redirected to the login page"
	case !result.Login && !result.Configured:
		messageCN = "没有保存 Cookie，但当前匿名访问正常，可以不填"
		messageEN = "No cookie saved, but anonymous access works right now"
		valid = true
	}
	c.JSON(http.StatusOK, gin.H{
		"configured":  result.Configured,
		"valid":       valid,
		"login":       result.Login,
		"logged_in":   result.LoggedIn,
		"http_status": result.HTTPStatus,
		"elapsed_ms":  result.ElapsedMS,
		"error":       result.Error,
		"message_zh":  messageCN,
		"message_en":  messageEN,
	})
}
