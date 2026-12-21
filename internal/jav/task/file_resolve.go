package task

import (
	"context"
	"errors"
	"strings"

	"javboss/internal/jav/scrape"
	"javboss/internal/jav/scrape/metadata"
	"javboss/internal/models"
	"javboss/internal/util"
)

// findExistingJav 在本地库按候选番号查找已有影片；同时尝试补全号段（GANA-1965 → 200GANA-1965）。
func (batch *Batch) findExistingJav(ctx context.Context, codes []string) (*models.Jav, error) {
	for _, code := range codes {
		variants := []string{code}
		if display := metadata.DisplayCode(code); display != "" && display != code {
			variants = append(variants, display)
		}
		if canonical, ok := util.NormalizeFC2Code(code); ok {
			variants = append(variants, canonical, "FC2-"+strings.TrimPrefix(canonical, "FC2-PPV-"))
		}
		for _, variant := range variants {
			existing, err := batch.store.GetJavByCode(ctx, variant)
			if err != nil {
				return nil, err
			}
			if existing != nil {
				return existing, nil
			}
		}
	}
	return nil, nil
}

// resolve 先按候选顺序查本地库。全部未命中时才请求外部元数据并保存影片。
// 这里得到的影片 ID 供各文件分别关联，封面和缺失字段由后续 Complete 处理。
func (batch *Batch) resolve(ctx context.Context, job *models.JavScrapeMovieTask, codes []string, candidates util.JavCodeCandidates, shared *flight) error {
	recorder := steps{list: &job.Steps, flush: func() error { return shared.publish(job.Steps) }}
	existing, err := batch.findExistingJav(ctx, codes)
	if err != nil {
		return err
	}
	if existing != nil {
		job.JavID, job.Code = existing.ID, existing.Code
		return recorder.record(models.JavScrapeStep{Name: "local", Status: "success", Data: map[string]any{"code": job.Code}})
	}
	if err := recorder.record(models.JavScrapeStep{Name: "local", Status: "not_found"}); err != nil {
		return err
	}
	var info *scrape.JavInfo
	err = recorder.run(ctx, "metadata", func(ctx context.Context) (stepResult, error) {
		var lookupErr error
		info, lookupErr = scrape.ResolveJavCandidates(ctx, candidates)
		if lookupErr != nil {
			return stepResult{}, lookupErr
		}
		enrichMovieCast(ctx, info)
		return stepResult{data: map[string]any{"code": info.Code, "title": info.Title}}, nil
	})
	// 区分没有匹配影片（unmatched）与查询出错（failed）。
	if errors.Is(err, scrape.ErrNotFound) {
		return errUnmatched
	}
	if err != nil {
		return err
	}
	return recorder.run(ctx, "save", func(ctx context.Context) (stepResult, error) {
		movie, saveErr := batch.store.CreateScanJav(ctx, info)
		if saveErr != nil {
			return stepResult{}, saveErr
		}
		job.JavID, job.Code = movie.ID, movie.Code
		return stepResult{data: map[string]any{"code": job.Code}}, nil
	})
}

// FC2 番号有多种写法，直接比较失败后再比较规范化结果。
func matchesJavCode(linked, candidate string) bool {
	if strings.EqualFold(strings.TrimSpace(linked), candidate) {
		return true
	}
	fc2, ok := util.NormalizeFC2Code(candidate)
	if !ok {
		return false
	}
	current, ok := util.NormalizeFC2Code(linked)
	return ok && current == fc2
}

// 手动指定的番号优先于文件名。普通手动番号同时参与有码和无码查询。
func javScrapeCodesForVideo(filename, forcedCode string) util.JavCodeCandidates {
	forcedCode = strings.TrimSpace(forcedCode)
	if fc2, ok := util.NormalizeFC2Code(forcedCode); ok {
		return util.JavCodeCandidates{FC2: []string{fc2}}
	}
	if forcedCode != "" {
		return util.JavCodeCandidates{Censored: []string{forcedCode}}
	}
	return util.ExtractJavCodeCandidates(filename)
}

// enrichMovieCast keeps the dev-specific cast fixes: amateur/MGS titles often
// list a stage name or a male name on the studio site, so use the source that
// knows the actual actress before persisting the movie.
func enrichMovieCast(ctx context.Context, info *scrape.JavInfo) {
	if info == nil {
		return
	}
	if metadata.PrefersCastFromAVWiki(info.Code) {
		names := scrape.LookupActressNamesByCode(ctx, info.Code)
		if len(names) == 0 {
			names = scrape.LookupActressNamesFromJavDB(ctx, info.Code)
		}
		if len(names) > 0 {
			info.Actors = names
		}
	}
	info.Actors = scrape.FilterActorNames(info.Actors)
	info.MaleActors = scrape.FilterActorNames(info.MaleActors)
	if metadata.PrefersCastFromJavDB(info.Code) {
		if names := scrape.LookupActressNamesFromJavDB(ctx, info.Code); len(names) > 0 {
			info.Actors = names
		}
	}
}

func forcedJavScrapeCode(override string) string {
	override = util.NormalizeJavScrapeOverride(override)
	if override == "" || override == models.JavScrapeOverrideSkip {
		return ""
	}
	return strings.TrimPrefix(override, models.JavScrapeOverrideManualPrefix)
}
