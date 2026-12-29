const OPEN = "<think>";
const CLOSE = "</think>";

function partialSuffix(text: string, tag: string) {
  for (let k = Math.min(tag.length - 1, text.length); k > 0; k--) {
    if (text.endsWith(tag.slice(0, k))) return k;
  }
  return 0;
}

export function createThinkStreamer(onReasoning?: (text: string) => void) {
  let inside = false;
  let buffer = "";
  let started = false;
  let reasoningStarted = false;

  const emit = (text: string, isReasoning: boolean) => {
    if (isReasoning) {
      if (!reasoningStarted) {
        text = text.replace(/^\s+/, "");
        if (text) reasoningStarted = true;
      }
      if (text && onReasoning) onReasoning(text);
    } else {
      if (!started) {
        text = text.replace(/^\s+/, "");
        if (text) started = true;
      }
    }
  };

  const emitReasoning = (text: string) => {
    if (!reasoningStarted) {
      text = text.replace(/^\s+/, "");
      if (text) reasoningStarted = true;
    }
    if (text && onReasoning) onReasoning(text);
  };

  const partialSuffix = (text: string, tag: string) => {
    for (let k = Math.min(tag.length - 1, text.length); k > 0; k--) {
      if (text.endsWith(tag.slice(0, k))) return k;
    }
    return 0;
  };

  return {
    push(chunk: string) {
      buffer += chunk;
      for (;;) {
        if (inside) {
          const end = buffer.indexOf(CLOSE);
          if (end < 0) {
            const keep = partialSuffix(buffer, CLOSE);
            emitReasoning(buffer.slice(0, buffer.length - keep));
            buffer = buffer.slice(buffer.length - keep);
            return;
          }
          emitReasoning(buffer.slice(0, end));
          buffer = buffer.slice(end + CLOSE.length);
          inside = false;
          continue;
        }
        const start = buffer.indexOf(OPEN);
        if (start < 0) {
          const keep = partialSuffix(buffer, OPEN);
          emit(buffer.slice(0, buffer.length - keep), false);
          buffer = buffer.slice(buffer.length - keep);
          return;
        }
        emit(buffer.slice(0, start), false);
        buffer = buffer.slice(start + OPEN.length);
        inside = true;
      }
    },
    flush() {
      if (inside) emitReasoning(buffer);
      const rest = inside ? "" : buffer;
      inside = false;
      buffer = "";
      return emit(rest, false);
    }
  };
}
