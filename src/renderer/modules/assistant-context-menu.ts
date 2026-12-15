export function installAssistantContextMenu(options: {
    targets: (HTMLElement | null)[];
    enabled: () => boolean;
    bubble: HTMLElement | null;
    speak: () => void;
    finish: () => void;
    rename: () => void;
    error: (message: string) => void;
}) {
    const ipc = require("electron").ipcRenderer;
    let active=false, waiting=false, opening=0, previousFocus:HTMLElement|null=null;
    const close=(restore=false)=>{
        opening++;
        waiting=false;
        if(!active)return;
        active=false;
        options.bubble?.classList.remove("has-choices","visible");
        options.bubble?.querySelector(".assistant-replies")?.remove();
        options.finish();
        if(restore&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
    };
    const open = async (event: MouseEvent) => {
        if (!options.enabled()) return;
        event.preventDefault();
        event.stopPropagation();
        close();
        const request=++opening;
        waiting=true;
        try {
            const result = await ipc.invoke("assistant-context-menu");
            if(request!==opening||!options.enabled()||!options.bubble)return;
            waiting=false;
            if (!result.ok) throw Error(result.error);
            previousFocus=document.activeElement as HTMLElement|null;
            options.speak();
            active=true;
            const replies=document.createElement("div");
            replies.className="assistant-replies";
            replies.setAttribute("role","group");
            replies.setAttribute("aria-label","Scegli cosa fare");
            for(const [choice,label] of [["rename","Cambia nome"],["work-planner","Apri il mio programma di lavoro"]]){
                const button=document.createElement("button");
                button.type="button";button.textContent=label;button.dataset.assistantReply=choice;
                button.disabled=choice==="work-planner"&&!result.workPlannerEnabled;
                button.addEventListener("click",async()=>{
                    close();
                    if(choice==="rename"){options.rename();return;}
                    try{const opened=await ipc.invoke("work-planner-open");if(!opened.ok)throw Error(opened.error);}
                    catch(error){options.error((error as Error).message);}
                });
                replies.append(button);
            }
            options.bubble.append(replies);
            options.bubble.classList.add("has-choices","visible");
            replies.querySelector<HTMLButtonElement>("button")?.focus({preventScroll:true});
        } catch (error) { if(request===opening){waiting=false;options.error((error as Error).message);} }
    };
    for (const target of new Set(options.targets)) target?.addEventListener("contextmenu", open);
    document.addEventListener("keydown",event=>{if((active||waiting)&&event.key==="Escape"){event.preventDefault();close(true);}});
    document.addEventListener("pointerdown",event=>{
        if(!active&&!waiting)return;
        const target=event.target as Node;
        if(options.bubble?.contains(target)||options.targets.some(e=>e?.contains(target)))return;
        close();
    },true);
    window.addEventListener("blur",()=>close());
    return {close};
}
