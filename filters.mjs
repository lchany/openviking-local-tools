// Only text that contains no instruction is dropped. Acknowledgments that
// might signify approval (同意、确认、好、执行、继续) are intentionally retained.
export const redact=[
 String.raw`s#\bBearer\s+[A-Za-z0-9_.~+/=-]{8,}#Bearer [REDACTED]#gi`,
 String.raw`s#\b(?:sk-|ghp_|github_pat_)[a-zA-Z0-9_-]{12,}#[REDACTED]#g`,
 String.raw`s#((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|密码|密钥)["']?\s*[:=：]\s*["']?)[^\s"',;}{]{4,}#$1[REDACTED]#gi`
]
export const capture=[...redact,
 'user:d#^\\s*(?:谢谢(?:你)?|辛苦了|多谢|thanks|thank you)[。！!,.，\\s]*$#i',
 'assistant:d#^\\s*(?:收到|好的|明白了?|不客气|不用谢)[。！!,.，\\s]*$#i'
]
export function settings(base){
 return {...base,captureFilters:[...new Set([...(base.captureFilters??[]),...capture])],
 recallQueryFilters:[...new Set([...redact,...(base.recallQueryFilters??[])])],
 captureToolMaxChars:Math.min(base.captureToolMaxChars??1000000,4000)}
}
