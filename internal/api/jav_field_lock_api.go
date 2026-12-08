package api

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	dbpkg "javboss/internal/db"
)

// listJavFieldLocks 返回该作品被锁定的刮削字段。
func listJavFieldLocks(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid jav id"})
		return
	}
	fields, err := dbpkg.Default().JavFieldLocks(c.Request.Context(), id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "读取字段锁定失败"})
		return
	}
	c.JSON(http.StatusOK, gin.H{"locked_fields": fields})
}

// setJavFieldLock 打开/关闭单个字段的锁定。
func setJavFieldLock(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid jav id"})
		return
	}
	field := strings.TrimSpace(c.Param("field"))
	var body struct {
		Locked *bool `json:"locked"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.Locked == nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "locked 必填"})
		return
	}
	fields, err := dbpkg.Default().SetJavFieldLock(c.Request.Context(), id, field, *body.Locked)
	if err != nil {
		if errors.Is(err, dbpkg.ErrJavFieldLocked) {
			c.JSON(http.StatusConflict, gin.H{"error": "字段已锁定"})
			return
		}
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"locked_fields": fields})
}
