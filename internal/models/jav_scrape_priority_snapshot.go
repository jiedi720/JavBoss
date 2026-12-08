package models

import "time"

// JavScrapePrioritySnapshot 是刮削源优先级的一份命名快照。
type JavScrapePrioritySnapshot struct {
	ID        int64     `json:"id" gorm:"primaryKey"`
	Name      string    `json:"name" gorm:"not null;default:''"`
	Payload   string    `json:"payload" gorm:"not null;default:''"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func (JavScrapePrioritySnapshot) TableName() string {
	return "jav_scrape_priority_snapshot"
}
