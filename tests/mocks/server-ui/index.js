export const FormCancelationReason = { UserBusy: "UserBusy", UserClosed: "UserClosed" };
export const shown = [];
/** queued responses for the next show() calls: {selection} | {canceled, cancelationReason} */
export const responses = [];
export class ActionFormData { constructor(){this.buttons=[]} title(t){this.t=t;return this} body(b){this.b=b;return this} button(text,icon){this.buttons.push({text,icon});return this}
  show(p){ shown.push({player:p.name,title:this.t,body:this.b,buttons:this.buttons}); const r=responses.shift(); return Promise.resolve((typeof r==="function"?r():r) ?? {canceled:true,cancelationReason:"UserClosed"}); } }
export class ModalFormData { constructor(){this.controls=[]} title(t){this.t=t;return this}
  toggle(label,o){this.controls.push({type:"toggle",label,value:o?.defaultValue??false});return this}
  textField(label,placeholder,o){this.controls.push({type:"text",label,placeholder,value:o?.defaultValue??""});return this}
  slider(label,min,max,o){this.controls.push({type:"slider",label,min,max,value:o?.defaultValue??min});return this}
  dropdown(label,items,o){this.controls.push({type:"dropdown",label,items,value:o?.defaultValueIndex??0});return this}
  show(p){ shown.push({player:p.name,title:this.t,modal:true,controls:this.controls,buttons:[]}); const r=responses.shift(); const v=typeof r==="function"?r(this.controls):r; return Promise.resolve(v ?? {canceled:true,cancelationReason:"UserClosed"}); } }
