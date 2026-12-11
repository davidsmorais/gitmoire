import { div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { props, closeOverlay, notify, theme, exec, setShared } from "herdr";
import { READ, dialogFor, commandsFor, doneText, gitError } from "./git.js";

export class Dialog {
  init(cx) {
    const { action, ctx } = props();
    this.action = action;
    this.ctx = ctx;
    this.spec = dialogFor(action);
    this.inputs = new Map();
    this.checks = new Map();
    for (const input of this.spec?.inputs ?? []) {
      if (input.check) {
        this.checks.set(input.id, Boolean(input.value));
      } else {
        const state = InputState.new({ value: input.value ?? "" });
        state.on("submit", (_e, cx) => { void this.submit(cx); });
        this.inputs.set(input.id, state);
      }
    }
    this.handle = cx.focus_handle();
    this.handle.focus();
    const first = this.inputs.values().next().value;
    if (first) {
      first.focus();
      first.set_selected_range({ start: 0, end: first.value().length });
      cx.timer.after(300, () => first.focus());
    }
  }

  values() {
    const v = {};
    for (const [id, state] of this.inputs) v[id] = state.value();
    for (const [id, checked] of this.checks) v[id] = checked;
    return v;
  }

  async submit(cx) {
    if (this.busy) return;
    const overlay = props().overlay;
    let commands;
    try {
      commands = commandsFor(this.action, this.values());
    } catch (e) {
      notify({ title: "Git didn't run", body: String(e?.message ?? e), level: "error" });
      return;
    }
    this.busy = true;
    cx.notify();
    try {
      for (const args of commands) {
        const result = await exec("git", [...READ, ...args], { cwd: this.ctx.root, on: this.ctx.on ?? null });
        if (result.code !== 0) {
          notify({ title: "Git didn't run", body: gitError(result), level: "error" });
          closeOverlay(overlay);
          return;
        }
      }
      notify({ title: doneText(this.action, this.values()), body: this.ctx.root, level: "success", timeout: 3000 });
      closeOverlay(overlay);
    } catch (e) {
      notify({ title: "Git didn't run", body: String(e?.message ?? e), level: "error" });
      closeOverlay(overlay);
    } finally {
      setShared("gitmoire-graph.changed", Date.now());
      this.busy = false;
    }
  }

  render() {
    const t = theme();
    const overlay = props().overlay;
    if (!this.spec) return div();
    return v_flex().id("gitmoire-graph-dialog").size_full().p(16).gap(10).bg(t.popover).text_color(t.foreground)
      .on_key_down((e, cx) => {
        if (e.key === "escape") { closeOverlay(overlay); cx.stop_propagation(); }
      })
      .child(div().text_size(14).font_semibold().child(this.spec.title))
      .when(Boolean(this.spec.detail), (e) => e.child(div().text_size(12.5).text_color(t.muted).child(this.spec.detail)))
      .children((this.spec.inputs ?? []).map((input) => input.check
        ? h_flex().id(`gm-check-${input.id}`).h(30).gap(8).items_center().cursor_pointer()
            .on_click((_e, cx) => { this.checks.set(input.id, !this.checks.get(input.id)); cx.notify(); })
            .child(div().size(15).flex_none().rounded(4).border_1().border_color(this.checks.get(input.id) ? t.accent : t.input)
              .when(this.checks.get(input.id), (e) => e.bg(t.accent)))
            .child(div().text_size(12.5).child(input.label))
        : v_flex().gap(4)
            .child(div().text_size(11.5).text_color(t.muted).child(input.label))
            .child(Input.new(this.inputs.get(input.id)).w_full().h(30).px(8).rounded(7).border_1().border_color(t.input)
              .bg(t.background).text_size(12.8).text_color(t.foreground))))
      .child(h_flex().flex_1())
      .child(h_flex().gap(8).justify_end()
        .child(div().id("gm-dialog-cancel").h(30).px(12).flex().items_center().rounded(7).border_1().border_color(t.border).cursor_pointer()
          .hover((s) => s.bg(t.hover)).on_click(() => closeOverlay(overlay)).child("Cancel"))
        .child(div().id("gm-dialog-confirm").h(30).px(12).flex().items_center().rounded(7).cursor_pointer()
          .bg(this.spec.danger ? "#ef4343" : t.accent).text_color(this.spec.danger ? t.background : t.accent_foreground)
          .hover((s) => s.bg(this.spec.danger ? "#ef4343" : t.accent))
          .on_click((_e, cx) => { void this.submit(cx); })
          .child(this.busy ? "Working…" : this.spec.confirm)));
  }
}
