import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { props, closeOverlay, notify, theme, run, exec, openOverlay } from "herdr";
import { menuFor, dialogFor, dialogHeight } from "./git.js";

export class Menu {
  init(cx) {
    const { target, ctx } = props();
    this.ctx = ctx;
    this.items = menuFor(target, ctx);
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  showChanges() {
    try {
      run("layout.select", { stack: "panel-body", child: "changes" });
      run("layout.show", { id: "panel" });
    } catch { /* the panel ids belong to the gitmoire layout */ }
  }

  async choose(i, cx) {
    const it = this.items[i];
    if (!it || it.separator || this.busy) return;
    const a = it.action;
    const overlay = props().overlay;
    if (a.type === "copy") {
      cx.write_to_clipboard(a.text);
      closeOverlay(overlay);
      notify({ title: "Copied", body: a.text, level: "success", timeout: 2000 });
      return;
    }
    if (a.type === "showChanges") {
      closeOverlay(overlay);
      this.showChanges();
      return;
    }
    if (a.type === "openGitmoire") {
      closeOverlay(overlay);
      try {
        const result = await exec("gitmoire", ["open", this.ctx.root]);
        if (!result || result.code !== 0) notify({ title: "Could not open gitmoire", body: "Is the gitmoire CLI on PATH?", level: "error" });
      } catch {
        notify({ title: "Could not open gitmoire", body: "Is the gitmoire CLI on PATH?", level: "error" });
      }
      return;
    }
    const spec = dialogFor(a);
    if (!spec) return;
    closeOverlay(overlay);
    openOverlay({ mod: "gitmoire-graph", kind: "dialog", width: 420, height: dialogHeight(spec), props: { role: "dialog", action: a, ctx: this.ctx } });
  }

  render() {
    const t = theme();
    return v_flex().id("gitmoire-graph-menu").p(4).gap(1).rounded(8).border_1().border_color(t.border).bg(t.popover).text_size(12.5)
      .children(this.items.map((it, i) => it.separator
        ? div().h(9).flex_none().flex().items_center().child(div().h(1).w_full().bg(t.border))
        : div().id(`gm-menu-${i}`).h(30).px(10).flex_none().flex().items_center().rounded(5).truncate().cursor_pointer()
            .text_color(t.foreground).hover((s) => s.bg(t.raised + "99"))
            .on_click((_e, cx) => { void this.choose(i, cx); })
            .child(it.label)));
  }
}
