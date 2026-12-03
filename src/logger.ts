/**
 * Draft のログ出力先。既定は console。
 * 独自のロガー（pino 等）に差し替えたい場合は、この形のオブジェクトを
 * FrameworkOptions.logger に渡す。
 */
export interface Logger {
  info: (...args: unknown[]) => void;
  warn: (...args: unknown[]) => void;
  error: (...args: unknown[]) => void;
}

/** 既定のロガー（console への出力）。 */
export const consoleLogger: Logger = {
  info: (...args: unknown[]) => console.log(...args),
  warn: (...args: unknown[]) => console.warn(...args),
  error: (...args: unknown[]) => console.error(...args),
};
