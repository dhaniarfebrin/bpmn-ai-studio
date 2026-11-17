package ai

import "math"

// price is USD per 1M tokens, which equals micro-USD per token. Keep in step with the deepseek-flash
// row of src/lib/modelPricing.ts (a vitest compares them).
type price struct {
	Input, Output, CachedInput float64
}

var flashPrice = price{Input: 0.3, Output: 1.2, CachedInput: 0.006}

// Usage is the token usage of one provider call. InputTokens includes the cached ones.
type Usage struct {
	InputTokens  int64
	CachedTokens int64
	OutputTokens int64
}

// costMicro is the cost in millionths of a USD, rounded up so a call is never free.
func costMicro(u Usage) int64 {
	cached := min(max(u.CachedTokens, 0), max(u.InputTokens, 0))
	fresh := max(u.InputTokens, 0) - cached
	usd := float64(fresh)*flashPrice.Input + float64(cached)*flashPrice.CachedInput + float64(max(u.OutputTokens, 0))*flashPrice.Output
	return int64(math.Ceil(usd))
}
