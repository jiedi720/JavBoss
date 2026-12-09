package api

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"io"
	"net/http"
	"net/url"
	"strings"
	"unicode"
	"unicode/utf8"
)

const maxExternalLinkConfigBytes = 512 * 1024
const maxExternalIconBytes = 256 * 1024

type externalLinkSite struct {
	ID       string `json:"id"`
	Builtin  string `json:"builtin,omitempty"`
	Mirror   string `json:"mirror,omitempty"`
	Name     string `json:"name,omitempty"`
	Template string `json:"template,omitempty"`
	Icon     string `json:"icon,omitempty"`
}

type externalLinkLayout struct {
	Rows int `json:"rows"`
	Cols int `json:"cols"`
}

type externalLinksConfig struct {
	Version int                 `json:"version"`
	Layout  *externalLinkLayout `json:"layout,omitempty"`
	Sites   []externalLinkSite  `json:"sites"`
	Groups  map[string][]string `json:"groups"`
}

var builtinExternalSites = map[string]bool{
	"javlibrary": true, "javbus": true, "javdb": true,
	"javmenu": true, "missav": true, "avsox": true,
	// dev 自己加的外链站点，同样允许出现在配置里。
	"avbase": true, "njavtv": true, "avwiki": true,
	"dmm": true, "mgstage": true, "mteam": true, "ltxlib": true,
	"javranking": true, "jphoo": true, "machoav": true,
}

func externalHTTPURL(value string) (*url.URL, bool) {
	if len(value) > 2048 || strings.ContainsAny(value, "\\") || strings.IndexFunc(value, unicode.IsSpace) >= 0 {
		return nil, false
	}
	u, err := url.Parse(value)
	if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Hostname() == "" || u.User != nil || strings.ContainsAny(u.Host, "{}%") {
		return nil, false
	}
	return u, true
}

func normalizeExternalMirror(value string) (string, bool) {
	value = strings.TrimSpace(value)
	if value == "" {
		return "", true
	}
	u, ok := externalHTTPURL(value)
	if !ok || (u.Path != "" && u.Path != "/") || strings.ContainsAny(value, "?#{}") {
		return "", false
	}
	return u.Scheme + "://" + u.Host, true
}

func validExternalTemplate(value string) bool {
	if !strings.Contains(value, "{code}") || strings.ContainsAny(strings.ReplaceAll(value, "{code}", ""), "{}") {
		return false
	}
	_, ok := externalHTTPURL(value)
	return ok
}

func validExternalIcon(value string) bool {
	if value == "" {
		return true
	}
	if len(value) > base64.StdEncoding.EncodedLen(maxExternalIconBytes)+64 {
		return false
	}
	header, encoded, ok := strings.Cut(value, ",")
	if !ok {
		return false
	}
	mediaType := strings.TrimSuffix(strings.TrimPrefix(header, "data:"), ";base64")
	switch mediaType {
	case "image/png", "image/jpeg", "image/gif", "image/webp", "image/x-icon", "image/vnd.microsoft.icon", "image/svg+xml",
		// 浏览器对 .ico 常常给不出类型，留空或给通用类型时按内容判断。
		"", "application/octet-stream", "image/ico":
	default:
		return false
	}
	if header != "data:"+mediaType+";base64" {
		return false
	}
	data, err := base64.StdEncoding.Strict().DecodeString(encoded)
	if err != nil || len(data) == 0 || len(data) > maxExternalIconBytes {
		return false
	}
	if mediaType == "image/svg+xml" {
		return validExternalSVG(data)
	}
	detected := http.DetectContentType(data)
	if mediaType == "image/vnd.microsoft.icon" || mediaType == "image/ico" {
		mediaType = "image/x-icon"
	}
	switch detected {
	case "image/x-icon", "image/png", "image/jpeg", "image/gif", "image/webp":
		// 以实际内容为准：从网页另存的图标经常把 .webp/.png 改名成 .ico，
		// 浏览器按扩展名报 image/x-icon，和真实格式对不上就不再拦。
		return true
	default:
		return false
	}
}

// SVG icons are stored as data URLs and rendered only through img elements.
// Parse the entire document: MIME sniffing identifies SVG as generic XML/text.
func validExternalSVG(data []byte) bool {
	decoder := xml.NewDecoder(bytes.NewReader(bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf})))
	depth := 0
	seenRoot := false
	for {
		token, err := decoder.Token()
		if err == io.EOF {
			return seenRoot && depth == 0
		}
		if err != nil {
			return false
		}
		switch node := token.(type) {
		case xml.StartElement:
			if depth == 0 {
				if seenRoot || node.Name.Local != "svg" || node.Name.Space != "http://www.w3.org/2000/svg" {
					return false
				}
				seenRoot = true
			}
			depth++
		case xml.EndElement:
			depth--
		case xml.CharData:
			if depth == 0 && len(bytes.TrimSpace(node)) != 0 {
				return false
			}
		}
	}
}

// normalizeExternalIcon rewrites the data URL prefix to the format the bytes
// actually are, so an icon saved as ".ico" but really a webp/png still renders.
func normalizeExternalIcon(value string) string {
	if value == "" {
		return ""
	}
	header, encoded, ok := strings.Cut(value, ",")
	if !ok {
		return value
	}
	mediaType := strings.TrimSuffix(strings.TrimPrefix(header, "data:"), ";base64")
	if mediaType == "image/svg+xml" {
		return value
	}
	data, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		return value
	}
	switch detected := http.DetectContentType(data); detected {
	case "image/x-icon", "image/png", "image/jpeg", "image/gif", "image/webp":
		return "data:" + detected + ";base64," + encoded
	}
	return value
}

func normalizeExternalLinks(config externalLinksConfig) (string, bool) {
	if config.Version != 2 || len(config.Sites) > 32 || len(config.Groups) != 2 {
		return "", false
	}
	if layout := config.Layout; layout != nil {
		if layout.Cols == 0 {
			layout.Cols = 6
		}
		if layout.Cols < 1 || layout.Cols > 12 || layout.Rows < 0 || layout.Rows > 10 {
			return "", false
		}
	}
	seen := make(map[string]bool)
	customCount := 0
	for i := range config.Sites {
		site := &config.Sites[i]
		site.ID = strings.TrimSpace(site.ID)
		if !validJavSortRuleID(site.ID) || seen[site.ID] {
			return "", false
		}
		seen[site.ID] = true
		if site.Builtin != "" {
			mirror, ok := normalizeExternalMirror(site.Mirror)
			if !builtinExternalSites[site.Builtin] || !ok || site.Name != "" || site.Template != "" || site.Icon != "" {
				return "", false
			}
			site.Mirror = mirror
		} else {
			customCount++
			site.Name = strings.TrimSpace(site.Name)
			site.Template = strings.TrimSpace(site.Template)
			if site.Mirror != "" || site.Name == "" || utf8.RuneCountInString(site.Name) > 64 || !validExternalTemplate(site.Template) || !validExternalIcon(site.Icon) {
				return "", false
			}
			site.Icon = normalizeExternalIcon(site.Icon)
		}
		if builtinExternalSites[site.ID] && site.Builtin != site.ID {
			return "", false
		}
	}
	if customCount > 20 {
		return "", false
	}
	// 内置站点允许缺失：老配置存的是当时的站点集合，前端会补齐，
	// 这里强求全量反而会让老配置改任何一项都保存失败。
	for _, group := range []string{"censored", "uncensored"} {
		referenced, ok := config.Groups[group]
		// 空字符串是「空位」，会占用一个格子，所以上限按站点数留出余量。
		if !ok || referenced == nil || len(referenced) > len(config.Sites)+64 {
			return "", false
		}
		selected := make(map[string]bool)
		for _, id := range referenced {
			if id == "" {
				continue // 空位：保留占位，不需要指向真实站点
			}
			if !seen[id] || selected[id] {
				return "", false
			}
			selected[id] = true
		}
	}
	raw, err := json.Marshal(config)
	if err != nil || len(raw) > maxExternalLinkConfigBytes {
		return "", false
	}
	return string(raw), true
}
