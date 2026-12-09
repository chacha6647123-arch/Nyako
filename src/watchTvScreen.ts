/**
 * Switched-off, plain black screen of the TV the cat lifts overhead in watch-together mode.
 * Shared by the 2D canvas engine and the 3D engine (as a CanvasTexture).
 * Draws a `sw` x `sh` picture centred on the current origin.
 */
export function drawWatchTvScreen(ctx: CanvasRenderingContext2D, sw: number, sh: number): void {
  ctx.fillStyle = '#000000';
  ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
}
