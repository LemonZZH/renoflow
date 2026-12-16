import { authorizeMedia, upload, type Asset } from "./api";
export type SelectedFile = {
  path: string;
  name: string;
  size: number;
  asset?: Asset;
};
export const requestId = () =>
  Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);

export function appendTranscribedText(
  existing: string,
  transcript: string,
  maxLength = 19000,
): string {
  const cleaned = transcript.trim();
  if (!cleaned) return existing;
  const base = existing.replace(/\s+$/, "");
  const merged = base ? `${base}\n${cleaned}` : cleaned;
  return merged.slice(0, maxLength);
}
export async function selectFiles(
  kind: string,
  remaining: number,
): Promise<SelectedFile[]> {
  if (remaining < 1) throw new Error("最多选择 6 个附件");
  await authorizeMedia();
  const files =
    kind === "image"
      ? await new Promise<SelectedFile[]>((resolve, reject) =>
          wx.chooseMedia({
            count: remaining,
            mediaType: ["image"],
            sourceType: ["album", "camera"],
            success: (r) =>
              resolve(
                r.tempFiles.map((f) => ({
                  path: f.tempFilePath,
                  name: "photo." + (f.tempFilePath.split(".").pop() || "jpg"),
                  size: f.size,
                })),
              ),
            fail: reject,
          }),
        )
      : await new Promise<SelectedFile[]>((resolve, reject) =>
          wx.chooseMessageFile({
            count: remaining,
            type: "all",
            success: (r) =>
              resolve(
                r.tempFiles.map((f) => ({
                  path: f.path,
                  name: f.name,
                  size: f.size,
                })),
              ),
            fail: reject,
          }),
        );
  if (files.some((f) => f.size > 20 * 1024 * 1024))
    throw new Error("单个附件最多 20MB，请重新选择");
  return files;
}
export async function uploadFiles(
  files: SelectedFile[],
  changed: (files: SelectedFile[]) => void,
) {
  for (const file of files) {
    if (!file.asset) {
      file.asset = await upload(file.path, file.name);
      changed([...files]);
    }
  }
  return files.map((f) => f.asset!.id);
}
