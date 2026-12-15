"use client";

import type { KairosCore } from "@/components/kairos/use-kairos-core";
import {parseStructuredBacklog} from "@/lib/kairos-structured-backlog";

/**
 * Modal "Direcionar resposta" (Decisao / Risco / Conhecimento / Atividade),
 * compartilhado entre /chat, /voice e o painel do Kairos — a mesma
 * capacidade de transformar uma resposta em dado operacional, em qualquer
 * uma das tres superficies.
 */
export function KairosSaveDialog({ core }: { core: KairosCore }) {
  const { saveDialog } = core;
  if (!saveDialog) return null;
  const hierarchicalProposal=parseStructuredBacklog(saveDialog.message.content);
  const blockWholeReportAsStory=saveDialog.kind==="story"&&Boolean(hierarchicalProposal);

  const isSaving =
    core.decisionLoadingId === saveDialog.message.id ||
    core.riskLoadingId === saveDialog.message.id ||
    core.knowledgeLoadingId === saveDialog.message.id ||
    core.taskLoadingId === saveDialog.message.id ||
    core.destinationLoadingId === saveDialog.message.id;

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/45 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby="kairos-save-dialog-title" className="workspace-card w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-(--accent)">Registro no projeto</p>
            <h2 id="kairos-save-dialog-title" className="mt-1 text-lg font-semibold text-(--text-primary)">
              {saveDialog.kind === "choose"
                ? "Direcionar resposta do Kairos"
                : saveDialog.kind === "decision"
                  ? "Registrar decisao"
                  : saveDialog.kind === "risk"
                    ? "Registrar risco"
                    : saveDialog.kind === "knowledge"
                      ? "Guardar como conhecimento"
                      : saveDialog.kind==="meeting"?"Registrar reunião"
                  :saveDialog.kind==="story"?"Criar User Story"
                  :saveDialog.kind==="story-task"?"Criar Task de US"
                  :"Criar atividade no Kanban"}
            </h2>
            <p className="mt-1 text-sm text-(--text-secondary)">
              Revise e complete as informacoes antes de salvar em {core.selectedProject?.name ?? "este projeto"}.
            </p>
          </div>
          <button type="button" onClick={core.closeSaveDialog} className="workspace-button-secondary px-3 py-2 text-xs">Fechar</button>
        </div>

        {saveDialog.kind === "choose" ? (
          <div className="mt-6">
            <p className="text-sm font-medium text-(--text-primary)">Como deseja usar esta resposta?</p>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <button type="button" onClick={() => core.openSaveDialog("decision", saveDialog.message)} className="group flex min-h-36 items-start gap-4 rounded-2xl border border-(--border) bg-white p-5 text-left transition hover:border-(--accent) hover:bg-(--accent-ghost)">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-(--accent-soft) text-sm font-bold text-(--accent)">D</span>
                <span className="block">
                  <span className="block text-base font-semibold text-(--text-primary)">Decisao</span>
                  <span className="mt-1 block text-sm leading-5 text-(--text-secondary)">Formalize uma escolha, sua justificativa e o impacto esperado.</span>
                </span>
              </button>
              <button type="button" onClick={() => core.openSaveDialog("risk", saveDialog.message)} className="group flex min-h-36 items-start gap-4 rounded-2xl border border-(--border) bg-white p-5 text-left transition hover:border-(--accent) hover:bg-(--accent-ghost)">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 text-sm font-bold text-amber-700">R</span>
                <span className="block">
                  <span className="block text-base font-semibold text-(--text-primary)">Risco</span>
                  <span className="mt-1 block text-sm leading-5 text-(--text-secondary)">Registre impacto, probabilidade, responsavel e plano de mitigacao.</span>
                </span>
              </button>
              <button type="button" onClick={() => core.openSaveDialog("knowledge", saveDialog.message)} className="group flex min-h-36 items-start gap-4 rounded-2xl border border-(--border) bg-white p-5 text-left transition hover:border-(--accent) hover:bg-(--accent-ghost)">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-sm font-bold text-emerald-700">C</span>
                <span className="block">
                  <span className="block text-base font-semibold text-(--text-primary)">Conhecimento</span>
                  <span className="mt-1 block text-sm leading-5 text-(--text-secondary)">Guarde esta resposta como referencia e contexto permanente do projeto.</span>
                </span>
              </button>
              <button type="button" onClick={() => core.openSaveDialog("task", saveDialog.message)} className="group flex min-h-36 items-start gap-4 rounded-2xl border border-(--border) bg-white p-5 text-left transition hover:border-(--accent) hover:bg-(--accent-ghost)">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sm font-bold text-sky-700">K</span>
                <span className="block">
                  <span className="block text-base font-semibold text-(--text-primary)">Atividade no Kanban</span>
                  <span className="mt-1 block text-sm leading-5 text-(--text-secondary)">Crie um card para executar e acompanhar o trabalho no quadro.</span>
                </span>
              </button>
              <button type="button" onClick={() => core.openSaveDialog("meeting",saveDialog.message)} className="rounded-xl border p-4 text-left hover:bg-(--accent-ghost)"><strong>Reunião</strong><p className="text-xs">Registrar acompanhamento com origem e histórico.</p></button>
              <button type="button" onClick={() => core.openSaveDialog("story",saveDialog.message)} className="rounded-xl border p-4 text-left hover:bg-(--accent-ghost)"><strong>User Story</strong><p className="text-xs">Criar US no Backlog e vincular Feature ou Sprint existente.</p></button>
              <button type="button" onClick={() => core.openSaveDialog("story-task",saveDialog.message)} className="rounded-xl border p-4 text-left hover:bg-(--accent-ghost)"><strong>Task de US</strong><p className="text-xs">Criar atividade subordinada a uma US do projeto.</p></button>
            </div>
          </div>
        ) : saveDialog.kind === "decision" ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="sm:col-span-2 text-xs font-medium text-(--text-primary)">Titulo da decisao
              <input
                value={core.decisionForm.title}
                onChange={(event) => {
                  core.setDecisionForm((prev) => ({ ...prev, title: event.target.value }));
                  if (core.decisionTitleError) core.setDecisionTitleError(null);
                }}
                aria-invalid={Boolean(core.decisionTitleError)}
                className={`workspace-input mt-1 w-full ${core.decisionTitleError ? "field-invalid" : ""}`}
              />
              {core.decisionTitleError ? <p className="field-error">{core.decisionTitleError}</p> : null}
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Contexto
              <textarea value={core.decisionForm.context} onChange={(event) => core.setDecisionForm((prev) => ({ ...prev, context: event.target.value }))} className="workspace-input mt-1 min-h-24 w-full" />
            </label>
            <label className="sm:col-span-2 text-xs font-medium text-(--text-primary)">Decisão e justificativa específicas
              <textarea rows={5} value={core.decisionForm.reason} onChange={event=>core.setDecisionForm(prev=>({...prev,reason:event.target.value}))} className="workspace-input mt-1 w-full" placeholder="Registre somente o conteúdo desta decisão. O relatório integral permanece na conversa de origem."/>
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Impacto esperado
              <textarea value={core.decisionForm.impact} onChange={(event) => core.setDecisionForm((prev) => ({ ...prev, impact: event.target.value }))} className="workspace-input mt-1 min-h-24 w-full" />
            </label>
            <label className="sm:col-span-2 text-xs font-medium text-(--text-primary)">Artefato relacionado (opcional)
              <input value={core.decisionForm.artifactId} onChange={(event) => core.setDecisionForm((prev) => ({ ...prev, artifactId: event.target.value }))} className="workspace-input mt-1 w-full" />
            </label>
          </div>
        ) : saveDialog.kind==="meeting" ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <label className="text-xs">Título<input className="workspace-input mt-1 w-full" value={core.meetingForm.title} onChange={e=>core.setMeetingForm(f=>({...f,title:e.target.value}))}/></label>
            <label className="text-xs">Data/hora<input type="datetime-local" className="workspace-input mt-1 w-full" value={core.meetingForm.heldAt} onChange={e=>core.setMeetingForm(f=>({...f,heldAt:e.target.value}))}/></label>
            {([["participants","Participantes"],["objective","Objetivo"],["summary","Resumo e fonte original"],["advances","Avanços"],["decisions","Decisões"],["commitments","Compromissos"],["pendingItems","Pendências"],["risks","Riscos e impedimentos"],["sourceArtifactId","Documento de origem"]] as const).map(([key,label])=>
              <label key={key} className="text-xs sm:col-span-2">{label}<textarea className="workspace-input mt-1 w-full" rows={key==="summary"?4:2} value={core.meetingForm[key]} onChange={e=>core.setMeetingForm(f=>({...f,[key]:e.target.value}))}/></label>)}
            <label className="text-xs">Próximo acompanhamento<input type="datetime-local" className="workspace-input mt-1 w-full" value={core.meetingForm.nextFollowUp} onChange={e=>core.setMeetingForm(f=>({...f,nextFollowUp:e.target.value}))}/></label>
            <p className="sm:col-span-2 text-xs text-(--text-secondary)">Revise os dados antes de registrar. Nenhuma entrega será considerada concluída automaticamente.</p>
          </div>
        ) : saveDialog.kind==="story" ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {blockWholeReportAsStory&&<p role="alert" className="sm:col-span-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">Esta resposta contém múltiplos Épicos, Features e US. Para evitar cadastrar o relatório inteiro como uma única US, feche este formulário e selecione “Estruturar backlog” na resposta do Kairos.</p>}
            <label className="text-xs sm:col-span-2">Título da US<input className="workspace-input mt-1 w-full" value={core.storyForm.title} onChange={e=>core.setStoryForm(f=>({...f,title:e.target.value}))}/></label>
            <label className="text-xs sm:col-span-2">Descrição<textarea rows={4} className="workspace-input mt-1 w-full" value={core.storyForm.description} onChange={e=>core.setStoryForm(f=>({...f,description:e.target.value}))}/></label>
            <label className="text-xs sm:col-span-2">Critérios de aceite<textarea rows={2} className="workspace-input mt-1 w-full" value={core.storyForm.acceptanceCriteria} onChange={e=>core.setStoryForm(f=>({...f,acceptanceCriteria:e.target.value}))}/></label>
            <label className="text-xs">Feature existente<select className="workspace-select mt-1 w-full" value={core.storyForm.featureId} onChange={e=>core.setStoryForm(f=>({...f,featureId:e.target.value}))}><option value="">US independente</option>{core.scrumChoices.features.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
            <label className="text-xs">Sprint<select className="workspace-select mt-1 w-full" value={core.storyForm.sprintId} onChange={e=>core.setStoryForm(f=>({...f,sprintId:e.target.value}))}><option value="">Sem Sprint</option>{core.scrumChoices.sprints.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
            <label className="text-xs">Responsável<select className="workspace-select mt-1 w-full" value={core.storyForm.responsible} onChange={e=>core.setStoryForm(f=>({...f,responsible:e.target.value}))}><option value="">Não atribuído</option>{core.scrumChoices.members.map(x=><option key={x.email} value={x.email}>{x.name}</option>)}</select></label>
            <label className="text-xs">Prioridade<select className="workspace-select mt-1 w-full" value={core.storyForm.priority} onChange={e=>core.setStoryForm(f=>({...f,priority:e.target.value}))}><option value="baixa">Baixa</option><option value="media">Média</option><option value="alta">Alta</option><option value="critica">Crítica</option></select></label>
            <label className="text-xs">Início confirmado<input type="date" className="workspace-input mt-1 w-full" value={core.storyForm.startDate} onChange={e=>core.setStoryForm(f=>({...f,startDate:e.target.value}))}/></label>
            <label className="text-xs">Entrega prevista confirmada<input type="date" className="workspace-input mt-1 w-full" value={core.storyForm.dueDate} onChange={e=>core.setStoryForm(f=>({...f,dueDate:e.target.value}))}/></label>
          </div>
        ) : saveDialog.kind==="story-task" ? (
          <div className="mt-5 grid gap-3">
            <label className="text-xs">US existente<select className="workspace-select mt-1 w-full" value={core.storyTaskForm.storyId} onChange={e=>core.setStoryTaskForm(f=>({...f,storyId:e.target.value}))}><option value="">Selecione uma US</option>{core.scrumChoices.stories.map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
            <label className="text-xs">Título da Task<input className="workspace-input mt-1 w-full" value={core.storyTaskForm.title} onChange={e=>core.setStoryTaskForm(f=>({...f,title:e.target.value}))}/></label>
            <label className="text-xs">Descrição<textarea className="workspace-input mt-1 w-full" rows={4} value={core.storyTaskForm.description} onChange={e=>core.setStoryTaskForm(f=>({...f,description:e.target.value}))}/></label>
            <label className="text-xs">Responsável<select className="workspace-select mt-1 w-full" value={core.storyTaskForm.responsible} onChange={e=>core.setStoryTaskForm(f=>({...f,responsible:e.target.value}))}><option value="">Não atribuído</option>{core.scrumChoices.members.map(x=><option key={x.email} value={x.email}>{x.name}</option>)}</select></label>
          </div>
        ) : saveDialog.kind === "risk" ? (
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {core.riskDrafts.length > 0 ? <section className="sm:col-span-2 space-y-3">
              <p className="text-sm font-semibold">{core.riskDrafts.length} riscos identificados · {core.riskDrafts.filter(r=>r.selected).length} selecionados</p>
              <p className="text-xs text-(--text-secondary)">Revise os campos de cada risco. O cadastro será individual no projeto selecionado, sem copiar os campos de um risco para os demais.</p>
              <div className="flex flex-wrap gap-2"><button type="button" disabled={Boolean(core.riskLoadingId)} className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>core.setRiskDrafts(prev=>prev.map(r=>({...r,selected:true})))}>Selecionar todos</button><button type="button" disabled={Boolean(core.riskLoadingId)} className="workspace-button-secondary px-3 py-2 text-xs" onClick={()=>core.setRiskDrafts(prev=>prev.map(r=>({...r,selected:false})))}>Limpar seleção</button></div>
              {core.riskDrafts.map((risk,index)=><fieldset key={index} disabled={Boolean(core.riskLoadingId)} className="rounded-lg border p-3 space-y-2 min-w-0">
                <label className="flex items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={risk.selected} onChange={e=>core.setRiskDrafts(prev=>prev.map((x,i)=>i===index?{...x,selected:e.target.checked}:x))}/>Risco {index+1}</label>
                <label className="block text-xs">Título<input className="workspace-input mt-1 w-full" value={risk.title} onChange={e=>core.setRiskDrafts(prev=>prev.map((x,i)=>i===index?{...x,title:e.target.value}:x))}/></label>
                <div className="grid gap-2 sm:grid-cols-2">{([["impact","Impacto"],["probability","Probabilidade"],["owner","Responsável"]] as const).map(([key,label])=><label key={key} className="block text-xs">{label}<input className="workspace-input mt-1 w-full" value={risk[key]??(key==="impact"?risk.description:"")} onChange={e=>core.setRiskDrafts(prev=>prev.map((x,i)=>i===index?{...x,[key]:e.target.value}:x))}/></label>)}</div>
                <label className="block text-xs">Plano de mitigação<textarea className="workspace-input mt-1 w-full" rows={4} value={risk.mitigation??""} onChange={e=>core.setRiskDrafts(prev=>prev.map((x,i)=>i===index?{...x,mitigation:e.target.value}:x))}/></label>
              </fieldset>)}
              {core.riskTitleError&&<p role="alert" className="field-error">{core.riskTitleError}</p>}
            </section> : null}
            {core.riskDrafts.length===0 ? <><label className="sm:col-span-2 text-xs font-medium text-(--text-primary)">Titulo do risco
              <input
                value={core.riskForm.title}
                onChange={(event) => {
                  core.setRiskForm((prev) => ({ ...prev, title: event.target.value }));
                  if (core.riskTitleError) core.setRiskTitleError(null);
                }}
                aria-invalid={Boolean(core.riskTitleError)}
                className={`workspace-input mt-1 w-full ${core.riskTitleError ? "field-invalid" : ""}`}
              />
              {core.riskTitleError ? <p className="field-error">{core.riskTitleError}</p> : null}
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Impacto
              <input value={core.riskForm.impact} onChange={(event) => core.setRiskForm((prev) => ({ ...prev, impact: event.target.value }))} className="workspace-input mt-1 w-full" />
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Probabilidade
              <input value={core.riskForm.probability} onChange={(event) => core.setRiskForm((prev) => ({ ...prev, probability: event.target.value }))} className="workspace-input mt-1 w-full" />
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Responsavel
              <input value={core.riskForm.owner} onChange={(event) => core.setRiskForm((prev) => ({ ...prev, owner: event.target.value }))} className="workspace-input mt-1 w-full" />
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Plano de mitigacao
              <input value={core.riskForm.mitigation} onChange={(event) => core.setRiskForm((prev) => ({ ...prev, mitigation: event.target.value }))} className="workspace-input mt-1 w-full" />
            </label>
</> : null}
          </div>
        ) : saveDialog.kind === "knowledge" ? (
          <div className="mt-5 grid gap-3">
            <label className="text-xs font-medium text-(--text-primary)">Titulo do conhecimento
              <input
                value={core.knowledgeForm.title}
                onChange={(event) => {
                  core.setKnowledgeForm((prev) => ({ ...prev, title: event.target.value }));
                  if (core.knowledgeTitleError) core.setKnowledgeTitleError(null);
                }}
                aria-invalid={Boolean(core.knowledgeTitleError)}
                className={`workspace-input mt-1 w-full ${core.knowledgeTitleError ? "field-invalid" : ""}`}
              />
              {core.knowledgeTitleError ? <p className="field-error">{core.knowledgeTitleError}</p> : null}
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Categoria
              <input value={core.knowledgeForm.category} onChange={(event) => core.setKnowledgeForm((prev) => ({ ...prev, category: event.target.value }))} className="workspace-input mt-1 w-full" />
            </label>
            <label className="text-xs font-medium text-(--text-primary)">Conteudo que sera guardado
              <textarea
                value={core.knowledgeForm.content}
                onChange={(event) => {
                  core.setKnowledgeForm((prev) => ({ ...prev, content: event.target.value }));
                  if (core.knowledgeContentError) core.setKnowledgeContentError(null);
                }}
                aria-invalid={Boolean(core.knowledgeContentError)}
                className={`workspace-input mt-1 min-h-48 w-full ${core.knowledgeContentError ? "field-invalid" : ""}`}
              />
              {core.knowledgeContentError ? <p className="field-error">{core.knowledgeContentError}</p> : null}
            </label>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <div className="rounded-xl border border-(--border) bg-(--accent-ghost) px-4 py-3">
              <p className="text-sm font-semibold text-(--text-primary)">{core.taskDrafts.length} {core.taskDrafts.length === 1 ? "atividade identificada" : "atividades identificadas"}</p>
              <p className="mt-1 text-xs text-(--text-secondary)">Selecione e ajuste os cards que devem ser criados no Kanban.</p>{core.taskDrafts.length===0?<p role="status" className="mt-2 text-xs text-amber-700">Nenhuma ação executável identificada. Se o relatório contém apenas seções gerenciais, registre-o como conhecimento ou reunião, sem criar Tasks genéricas.</p>:null}
            </div>
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {core.taskDrafts.map((task, index) => (
                <div key={task.id} className="rounded-xl border border-(--border) bg-white p-3">
                  <label className="flex items-center gap-2 text-sm font-semibold text-(--text-primary)">
                    <input type="checkbox" checked={task.selected} onChange={(event) => core.setTaskDrafts((prev) => prev.map((item) => item.id === task.id ? { ...item, selected: event.target.checked } : item))} />
                    Atividade {index + 1}
                  </label>
                  <input value={task.title} disabled={!task.selected} onChange={(event) => core.setTaskDrafts((prev) => prev.map((item) => item.id === task.id ? { ...item, title: event.target.value } : item))} className="workspace-input mt-2 w-full" aria-label={`Titulo da atividade ${index + 1}`} />
                  <textarea value={task.description} disabled={!task.selected} onChange={(event) => core.setTaskDrafts((prev) => prev.map((item) => item.id === task.id ? { ...item, description: event.target.value } : item))} className="workspace-input mt-2 min-h-20 w-full" aria-label={`Descricao da atividade ${index + 1}`} />
                </div>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-medium text-(--text-primary)">Coluna do Kanban
                <select value={core.taskForm.columnKey} onChange={(event) => core.setTaskForm((prev) => ({ ...prev, columnKey: event.target.value }))} className="workspace-select mt-1 w-full">
                  <option value="todo">TO DO</option>
                  <option value="doing">DOING</option>
                  <option value="done">DONE</option>
                </select>
              </label>
              <label className="text-xs font-medium text-(--text-primary)">Prioridade
                <select value={core.taskForm.priority} onChange={(event) => core.setTaskForm((prev) => ({ ...prev, priority: event.target.value }))} className="workspace-select mt-1 w-full">
                  <option value="baixa">Baixa</option>
                  <option value="media">Media</option>
                  <option value="alta">Alta</option>
                  <option value="critica">Critica</option>
                </select>
              </label>
              <label className="text-xs font-medium text-(--text-primary)">Data limite (opcional)
                <input type="date" value={core.taskForm.dueDate} onChange={(event) => core.setTaskForm((prev) => ({ ...prev, dueDate: event.target.value }))} className="workspace-input mt-1 w-full" />
              </label>
            </div>
          </div>
        )}

        {saveDialog.kind !== "choose" ? (
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={core.closeSaveDialog} disabled={isSaving} className="workspace-button-secondary px-4 py-2 text-sm">Cancelar</button>
            <button
              type="button"
              onClick={() => void (
                saveDialog.kind === "decision" ? core.handleSaveDecision()
                  : saveDialog.kind === "risk" ? core.handleSaveRisk()
                    : saveDialog.kind === "knowledge" ? core.handleSaveKnowledge()
                      : ["meeting","story","story-task"].includes(saveDialog.kind) ? core.handleSaveStructuredDestination()
                      : core.handleSaveTask()
              )}
              disabled={isSaving||blockWholeReportAsStory}
              className="workspace-button-primary px-4 py-2 text-sm"
            >
              {isSaving ? "Salvando..." : saveDialog.kind==="risk"&&core.riskDrafts.length ? "Cadastrar "+core.riskDrafts.filter(r=>r.selected).length+" risco(s)" : "Confirmar e salvar"}
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
