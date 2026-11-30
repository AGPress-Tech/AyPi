import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { TableKit } from "@tiptap/extension-table";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyleKit } from "@tiptap/extension-text-style";

export function createQualityRichEditor(element: HTMLElement,toolbar:HTMLElement,onChange:()=>void) {
    const editor=new Editor({element,extensions:[StarterKit.configure({link:false,code:false,codeBlock:false}),TableKit.configure({table:{resizable:true}}),TextAlign.configure({types:["heading","paragraph"]}),TextStyleKit],editable:false,content:"<p></p>",onUpdate:onChange});
    const commands:[string,string,(chain:any)=>any][]=[
        ["bold","Grassetto",c=>c.toggleBold()],["italic","Corsivo",c=>c.toggleItalic()],["underline","Sottolineato",c=>c.toggleUnderline()],["strike","Barrato",c=>c.toggleStrike()],
        ["bulletList","Elenco puntato",c=>c.toggleBulletList()],["orderedList","Elenco numerato",c=>c.toggleOrderedList()],
        ["left","Sinistra",c=>c.setTextAlign("left")],["center","Centro",c=>c.setTextAlign("center")],["right","Destra",c=>c.setTextAlign("right")],["justify","Giustifica",c=>c.setTextAlign("justify")],
        ["table","Inserisci tabella",c=>c.insertTable({rows:3,cols:3,withHeaderRow:true})],["addRow","+ Riga",c=>c.addRowAfter()],["addColumn","+ Colonna",c=>c.addColumnAfter()],
        ["deleteRow","Elimina riga",c=>c.deleteRow()],["deleteColumn","Elimina colonna",c=>c.deleteColumn()],["deleteTable","Elimina tabella",c=>c.deleteTable()],
        ["undo","Annulla",c=>c.undo()],["redo","Ripeti",c=>c.redo()],
    ];
    toolbar.innerHTML=`<label>Stile<select data-block><option value="p">Normale</option><option value="1">Titolo 1</option><option value="2">Titolo 2</option><option value="3">Titolo 3</option></select></label><label>Carattere<select data-font>${["Calibri","Arial","Cambria","Times New Roman","Verdana","Georgia"].map(f=>`<option>${f}</option>`).join("")}</select></label><label>Dimensione<select data-size>${[8,9,10,11,12,14,16,18,20,24,28,32,36,48,72].map(n=>`<option value="${n}pt" ${n===11?"selected":""}>${n}</option>`).join("")}</select></label><label>Colore<input type="color" data-color value="#111111"></label>${commands.map(([id,label])=>`<button type="button" data-command="${id}" title="${label}">${label}</button>`).join("")}`;
    for(const button of toolbar.querySelectorAll<HTMLButtonElement>("[data-command]")){
        button.onmousedown=e=>e.preventDefault();button.onclick=()=>{const command=commands.find(([id])=>id===button.dataset.command)!;command[2](editor.chain().focus()).run();sync();};
    }
    toolbar.querySelector<HTMLSelectElement>("[data-block]")!.onchange=e=>{const value=(e.target as HTMLSelectElement).value;const chain=editor.chain().focus();value==="p"?chain.setParagraph().run():chain.setHeading({level:Number(value) as 1|2|3}).run();};
    toolbar.querySelector<HTMLSelectElement>("[data-font]")!.onchange=e=>editor.chain().focus().setFontFamily((e.target as HTMLSelectElement).value).run();
    toolbar.querySelector<HTMLSelectElement>("[data-size]")!.onchange=e=>editor.chain().focus().setFontSize((e.target as HTMLSelectElement).value).run();
    toolbar.querySelector<HTMLInputElement>("[data-color]")!.oninput=e=>editor.chain().focus().setColor((e.target as HTMLInputElement).value).run();
    function sync(){
        for(const button of toolbar.querySelectorAll<HTMLButtonElement>("[data-command]")){
            const id=button.dataset.command!;button.setAttribute("aria-pressed",String(editor.isActive(id)));
            if(["addRow","addColumn","deleteRow","deleteColumn","deleteTable"].includes(id))button.disabled=!editor.isActive("table");
        }
        const heading=editor.getAttributes("heading").level;
        toolbar.querySelector<HTMLSelectElement>("[data-block]")!.value=heading?String(heading):"p";
        toolbar.querySelector<HTMLSelectElement>("[data-font]")!.value=editor.getAttributes("textStyle").fontFamily || "Calibri";
        toolbar.querySelector<HTMLSelectElement>("[data-size]")!.value=editor.getAttributes("textStyle").fontSize || "11pt";
    }
    editor.on("selectionUpdate",sync);editor.on("transaction",sync);
    return editor;
}
