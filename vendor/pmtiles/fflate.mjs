// Stand-in for fflate. PMTiles uses the browser's own DecompressionStream, which every current
// browser has, and only falls back to fflate without it; this saves 89 KB.
export function decompressSync() { throw new Error("DecompressionStream is not available in this browser"); }
