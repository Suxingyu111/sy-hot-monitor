# 报告格式

## 突发热点简报

```markdown
## 今日最值得看

1. 标题
   - 结论：一句话说明发生了什么。
   - 判断：可信度 / 热度 / 风险 / 证据等级。
   - 为什么值得看：影响、受众、行动价值。
   - 关键证据：来源链接 1；来源链接 2。
   - 仍需核验：没有则写 "暂无"。
```

## 日报

```markdown
## AI 热点日报

### 高优先级

### 值得观察

### 噪声和降级

### 明天继续盯
```

## 写作选题清单

```markdown
| 选题 | 角度 | 可信度 | 热度 | 证据 | 建议动作 |
| --- | --- | --- | --- | --- | --- |
```

## 结构化 JSON

```json
{
  "topic": "string",
  "generatedAt": "ISO string",
  "hotspots": [
    {
      "title": "string",
      "summary": "string",
      "eventType": "string",
      "confidence": "high | medium | low",
      "heatScore": 0,
      "spoofRisk": "high | medium | low",
      "notificationLevel": "immediate | digest | none",
      "evidenceGrade": "A | B | C | D",
      "sources": [
        { "title": "string", "url": "string", "platform": "string" }
      ],
      "needsVerification": false
    }
  ]
}
```
