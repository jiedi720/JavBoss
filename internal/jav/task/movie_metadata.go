package task

import (
	"context"
	"fmt"
	"strings"

	"javboss/internal/db"
	"javboss/internal/jav/scrape"
)

type movieLookup func(context.Context, string, scrape.Provider, int64) (*scrape.JavInfo, error)

// fillField 返回该字段是否可用，包含原本已有和本次写入成功两种情况。
// 已有字段直接跳过。缺少发行日期时不发起需要日期校验的查询。
func (work *movieSteps) fillField(ctx context.Context, name string, exists bool) (bool, error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	if exists {
		return true, work.steps.skip(name, "exists")
	}
	if work.movie.ReleaseUnix <= 0 {
		return false, work.steps.skip(name, "undated")
	}

	filled := false
	err := work.steps.run(ctx, name, func(ctx context.Context) (stepResult, error) {
		lookup := func(ctx context.Context, code string, provider scrape.Provider, _ int64) (*scrape.JavInfo, error) {
			return scrape.LookupJavByCode(ctx, code, provider)
		}
		data, err := work.batch.fillMovieMetadata(ctx, work.movie.JavEnrichmentItem, name, lookup)
		if err != nil {
			return stepResult{}, err
		}
		if len(data) == 0 {
			return stepResult{}, scrape.ErrNotFound
		}
		// 确认无系列也是成功补全，但没有可关联片商的系列。
		filled = data["no_series"] != true
		return stepResult{data: data}, nil
	})
	work.recordFailure(err)
	return filled, nil
}

// 系列与厂商的关联只读写本地数据库，即使没有发行日期也可以执行。
func (work *movieSteps) linkSeries(ctx context.Context, hasSeries, hasStudio bool) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	if !hasSeries {
		return work.steps.skip("series_studio", "no_series")
	}
	if !hasStudio {
		return work.steps.skip("series_studio", "no_studio")
	}
	err := work.steps.run(ctx, "series_studio", func(ctx context.Context) (stepResult, error) {
		return work.batch.linkSeriesStudio(ctx, work.movie.ID)
	})
	work.recordFailure(err)
	return nil
}

// 按字段选择独立的补全流程。返回值只包含本次实际写入的数据，供步骤详情展示。
func (batch *Batch) fillMovieMetadata(ctx context.Context, item db.JavEnrichmentItem, field string, lookup movieLookup) (map[string]any, error) {
	if strings.TrimSpace(item.Code) == "" || item.ReleaseUnix <= 0 {
		return nil, nil
	}
	switch field {
	case "studio":
		return batch.fillStudio(ctx, item, lookup)
	case "series":
		return batch.fillSeries(ctx, item, lookup)
	case "idols":
		return batch.fillIdols(ctx, item, lookup)
	default:
		return nil, fmt.Errorf("unsupported movie field %q", field)
	}
}

// 明确标记为无码时用无码数据源；老记录没标记但属于 HEYZO 这类无码厂的也按无码处理。
func isUncensored(item db.JavEnrichmentItem) bool {
	if item.IsUncensored != nil {
		return *item.IsUncensored
	}
	code := strings.ToUpper(strings.TrimSpace(item.Code))
	return strings.HasPrefix(code, "HEYZO-") || strings.HasPrefix(code, "HEYZO_")
}
