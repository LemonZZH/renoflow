type ResolvePrivacy = (result: {
  event: "agree" | "disagree";
  buttonId?: string;
}) => void;
let resolvePrivacy: ResolvePrivacy | undefined;
Component({
  data: { visible: false },
  lifetimes: {
    attached() {
      // The bundled typings describe resolve as GeneralCallbackResult; the platform supplies a callback.
      wx.onNeedPrivacyAuthorization((resolve) => {
        resolvePrivacy = resolve as unknown as ResolvePrivacy;
        this.setData({ visible: true });
      });
    },
    detached() {
      resolvePrivacy?.({ event: "disagree" });
      resolvePrivacy = undefined;
    },
  },
  methods: {
    open() {
      wx.openPrivacyContract({
        fail: () =>
          wx.showToast({ title: "请在管理平台配置隐私指引", icon: "none" }),
      });
    },
    accept() {
      resolvePrivacy?.({ event: "agree", buttonId: "privacy-agree" });
      resolvePrivacy = undefined;
      this.setData({ visible: false });
    },
    decline() {
      resolvePrivacy?.({ event: "disagree" });
      resolvePrivacy = undefined;
      this.setData({ visible: false });
    },
  },
});
