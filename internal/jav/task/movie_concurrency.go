package task

import (
	"context"
	"strings"
)

// 旧任务取消后可能还在保存最终状态。按影片 ID 串行写入，防止旧结果覆盖新任务。
var movieLocks = make(map[int64]chan struct{})

func acquireMovie(ctx context.Context, movieID int64) (func(), error) {
	for {
		coordinator.Lock()
		done := movieLocks[movieID]
		if done == nil {
			done = make(chan struct{})
			movieLocks[movieID] = done
			coordinator.Unlock()
			return func() {
				coordinator.Lock()
				delete(movieLocks, movieID)
				close(done)
				coordinator.Unlock()
			}, nil
		}
		coordinator.Unlock()
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-done:
			// 前一个任务已释放锁，回到循环重新竞争执行权。
		}
	}
}

const CoverConcurrency = 5
const MetadataConcurrency = 8

// 封面和元数据分别限制并发。不同影片可以同时处于不同阶段。
var coverSlots = make(chan struct{}, CoverConcurrency)
var metadataSlots = make(chan struct{}, MetadataConcurrency)

// 网盘/挂载目录中的作品按人类操作方式逐部挂削：关联、封面、元数据三个阶段
// 共用容量为 1 的全局闸门，同一时刻只允许一个网盘作品的一个操作在执行，
// 本地目录仍走上面的独立并发名额。
var cloudOperationSlots = make(chan struct{}, 1)

func isCloudDirectory(path string, cloudScanMode bool) bool {
	if cloudScanMode {
		return true
	}
	clean := strings.ToLower(strings.ReplaceAll(path, "\\", "/"))
	return strings.Contains(clean, "@remote/") || strings.Contains(clean, "open115:")
}

func (batch *Batch) slotFor(slots chan struct{}) chan struct{} {
	if batch.cloudSequential.Load() {
		return cloudOperationSlots
	}
	return slots
}

// 同一影片只占一个名额。已完成的阶段保持通道关闭，后来的文件可以立即复用结果。
func runMovieStage(ctx context.Context, slots chan struct{}, started chan struct{}, run func() error) error {
	select {
	case slots <- struct{}{}:
		defer func() { <-slots }()
		if err := ctx.Err(); err != nil {
			return err
		}
		close(started)
		return run()
	case <-ctx.Done():
		return ctx.Err()
	}
}
