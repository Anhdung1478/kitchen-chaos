import type { Messages } from "./types";

/** Vietnamese text; the type forces the same keys as `en`. */
export const vi: Messages = {
  common: {
    appName: "Kitchen Chaos",
    ok: "OK",
    cancel: "Hủy",
    back: "Quay lại",
    close: "Đóng",
    save: "Lưu",
    saving: "Đang lưu…",
    saved: "Đã lưu!",
    saveFailed: "Lưu không được.",
    retry: "Thử lại",
    loading: "Đang tải…",
    copy: "Sao chép",
    copied: "Đã chép!",
    you: "Bạn",
    on: "Bật",
    off: "Tắt",
    players: { one: "{count} đầu bếp", other: "{count} đầu bếp" },
    seconds: "{n} giây",
    languageName: { en: "English", vi: "Tiếng Việt" },
    a11y: {
      closeDialog: "Đóng hộp thoại",
      stars: "{n} trên 3 sao",
      progress: "Xong {n}%",
      chefPortrait: "Ảnh {chef}",
    },
  },
  item: { withState: "{name} {state}" },
};
