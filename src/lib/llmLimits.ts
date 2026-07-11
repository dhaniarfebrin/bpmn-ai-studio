export const MAX_TOKENS = 8192;
export const MAX_CONTINUATION_ROUNDS = 3;
export const COMMAND_BATCH_SIZE = 15;

export const CONTINUATION_HINT = `Your previous response was cut off by token limit. The [STATE] below reflects commands already applied. Emit ONLY the remaining JSON commands to finish the original request. Do NOT repeat commands for nodes/lanes/pools already present in [STATE].`;
