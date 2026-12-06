export const FormCancelationReason = { UserBusy: "UserBusy", UserClosed: "UserClosed" };
export const shown = [];
/** queued responses for the next show() calls: {selection} | {canceled, cancelationReason} */
export const responses = [];
export class ActionFormData { constructor(){this.buttons=[]} title(t){this.t=t;return this} body(b){this.b=b;return this} button(text,icon){this.buttons.push({text,icon});return this}
  show(p){ shown.push({player:p.name,title:this.t,body:this.b,buttons:this.buttons}); const r=responses.shift(); return Promise.resolve((typeof r==="function"?r():r) ?? {canceled:true,cancelationReason:"UserClosed"}); } }
