package api

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"javboss/internal/common/logging"
	dbpkg "javboss/internal/db"
	"javboss/internal/models"
)

const actorGenderContextKey = "javboss_actor_gender"

// withActorGender marks a route as belonging to the male actor module. Routes
// without it are the original actress endpoints and always use female.
func withActorGender(gender string) gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set(actorGenderContextKey, gender)
		c.Next()
	}
}

func actorGender(c *gin.Context) string {
	if value, exists := c.Get(actorGenderContextKey); exists {
		if gender, ok := value.(string); ok && models.IsValidActorGender(gender) {
			return gender
		}
	}
	return models.ActorGenderFemale
}

func actorNameCN(gender string) string {
	if gender == models.ActorGenderMale {
		return "男优"
	}
	return "女优"
}

func actorNameEN(gender string) string {
	if gender == models.ActorGenderMale {
		return "actor"
	}
	return "idol"
}

// respondActorError builds a gender-correct localized error. Placeholders %s in
// the templates are replaced with the localized actor noun.
func respondActorError(c *gin.Context, status int, cn, en string) {
	gender := actorGender(c)
	respondLocalizedError(c, status,
		strings.ReplaceAll(cn, "%s", actorNameCN(gender)),
		strings.ReplaceAll(en, "%s", actorNameEN(gender)),
	)
}

// respondActorConflictError names the actor that already owns the name or alias
// the user tried to save, instead of a vague "save failed".
func respondActorConflictError(c *gin.Context, conflict *dbpkg.JavActorConflictError) {
	nounCN := actorNameCN(actorGender(c))
	nounEN := actorNameEN(actorGender(c))
	ownerCN := fmt.Sprintf("%s（ID %d）", conflict.OtherName, conflict.OtherID)
	ownerEN := fmt.Sprintf("%s (ID %d)", conflict.OtherName, conflict.OtherID)

	var messageCN, messageEN string
	switch conflict.Kind {
	case dbpkg.JavActorConflictAliasOfName:
		messageCN = fmt.Sprintf(
			"保存失败：别名「%s」和另一位%s的名称重复，对方是 %s。请换一个别名，或先把两条记录合并。",
			conflict.Value, nounCN, ownerCN)
		messageEN = fmt.Sprintf(
			"Save failed: alias %q is already the name of another %s: %s. Use a different alias or merge the two records.",
			conflict.Value, nounEN, ownerEN)
	case dbpkg.JavActorConflictAliasOfAlias:
		messageCN = fmt.Sprintf(
			"保存失败：别名「%s」已经被 %s 使用。请换一个别名，或先把两条记录合并。",
			conflict.Value, ownerCN)
		messageEN = fmt.Sprintf(
			"Save failed: alias %q is already used by %s. Use a different alias or merge the two records.",
			conflict.Value, ownerEN)
	default:
		messageCN = fmt.Sprintf(
			"保存失败：名称「%s」已经被 %s 使用，同名只能有一个。请改名，或先把两条记录合并。",
			conflict.Value, ownerCN)
		messageEN = fmt.Sprintf(
			"Save failed: name %q is already used by %s. Rename it or merge the two records.",
			conflict.Value, ownerEN)
	}
	logging.Error("jav %s conflict kind=%s value=%q other=%d: %v",
		nounEN, conflict.Kind, conflict.Value, conflict.OtherID, conflict)
	respondLocalizedError(c, http.StatusConflict, messageCN, messageEN)
}

// requireActorGender rejects requests that address an actor through the wrong
// gender's endpoints. It also returns a proper 404 for missing ids.
func requireActorGender(c *gin.Context, id int64, gender string) bool {
	item, err := dbpkg.Default().GetJavIdolSummary(c.Request.Context(), id, nil)
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondActorError(c, http.StatusNotFound, "%s不存在", "%s was not found")
			return false
		}
		logging.Error("load jav actor gender id=%d: %v", id, err)
		respondActorError(c, http.StatusInternalServerError, "加载%s信息失败", "Failed to load %s information")
		return false
	}
	if item.Gender != gender {
		respondActorError(c, http.StatusNotFound, "%s不存在", "%s was not found")
		return false
	}
	return true
}

// deleteJavIdol removes a manually managed actor and all dependent rows.
func deleteJavIdol(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		respondActorError(c, http.StatusBadRequest, "%s ID 无效", "Invalid %s ID")
		return
	}
	gender := actorGender(c)
	if !requireActorGender(c, id, gender) {
		return
	}
	if err := dbpkg.Default().DeleteJavIdol(c.Request.Context(), id, gender); err != nil {
		logging.Error("delete jav actor id=%d: %v", id, err)
		respondActorError(c, http.StatusBadRequest, "删除%s失败", "Failed to delete %s")
		return
	}
	c.Status(http.StatusNoContent)
}
