package enrichment

import (
	"reflect"
	"testing"
	"time"

	"javboss/internal/jav/scrape/avdanyu"
)

func TestMaleActorNamesFromResult(t *testing.T) {
	tests := []struct {
		name   string
		result *avdanyu.Result
		code   string
		want   []string
	}{
		{
			name:   "nil result",
			result: nil,
			code:   "ABC-001",
			want:   nil,
		},
		{
			name: "exact code match",
			result: &avdanyu.Result{Works: []avdanyu.Work{
				{Code: "ABC-001", Actors: []string{"男优甲", "男优乙"}},
				{Code: "ABC-002", Actors: []string{"别人"}},
			}},
			code: "ABC-001",
			want: []string{"男优甲", "男优乙"},
		},
		{
			name: "maker prefix in stored code",
			result: &avdanyu.Result{Works: []avdanyu.Work{
				{Code: "259LUXU-1905", Actors: []string{"マッスル澤野"}},
			}},
			code: "LUXU-1905",
			want: []string{"マッスル澤野"},
		},
		{
			name: "single result without code",
			result: &avdanyu.Result{Works: []avdanyu.Work{
				{Code: "", Actors: []string{"男优甲"}},
			}},
			code: "ABC-001",
			want: []string{"男优甲"},
		},
		{
			name: "no match keeps nothing",
			result: &avdanyu.Result{Works: []avdanyu.Work{
				{Code: "XYZ-999", Actors: []string{"别人"}},
				{Code: "XYZ-998", Actors: []string{"别人二"}},
			}},
			code: "ABC-001",
			want: nil,
		},
		{
			name: "duplicates and label noise removed",
			result: &avdanyu.Result{Works: []avdanyu.Work{
				{Code: "ABC-001", Actors: []string{"男优甲", "男优甲", "出演男優", " "}},
			}},
			code: "ABC-001",
			want: []string{"男优甲"},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := maleActorNamesFromResult(tt.result, tt.code)
			if !reflect.DeepEqual(got, tt.want) {
				t.Fatalf("maleActorNamesFromResult = %#v, want %#v", got, tt.want)
			}
		})
	}
}

func TestMaleActorAttemptedExpires(t *testing.T) {
	code := "ATT-001"
	if maleActorRecentlyAttempted(code) {
		t.Fatal("fresh code reported as attempted")
	}
	maleActorMarkAttempted(code)
	if !maleActorRecentlyAttempted("att-001") {
		t.Fatal("attempted code was not remembered across case changes")
	}

	maleActorAttemptedMu.Lock()
	maleActorAttempted[normalizeMaleActorCode(code)] = time.Now().Add(-2 * maleActorRetryAfter)
	maleActorAttemptedMu.Unlock()
	if maleActorRecentlyAttempted(code) {
		t.Fatal("expired attempt still reported as recent")
	}
}

func TestCleanMaleActorNamesSplitsMergedRow(t *testing.T) {
	// Whatever source produced the row, a merged entry becomes separate actors.
	got := cleanMaleActorNames([]string{"大沢真司 黒田将稔", "花岡じった", "大沢真司"})
	want := []string{"大沢真司", "黒田将稔", "花岡じった"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("cleanMaleActorNames() = %q, want %q", got, want)
	}
}
