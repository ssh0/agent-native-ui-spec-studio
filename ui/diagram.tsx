import { useState } from "react";
import type { UiSpec } from "../shared/spec-schema.ts";
import { BpmnFlowPreview } from "./bpmn-flow-preview.tsx";
import { MermaidFlowPreview } from "./mermaid-preview.tsx";
import { Button } from "./primitives.tsx";
import { SourceEditor } from "./spec-editor-ui.tsx";

const MinusIcon = () => (
	<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
		<path d="M5 12h14" />
	</svg>
);
const PlusIcon = () => (
	<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
		<path d="M12 5v14M5 12h14" />
	</svg>
);
const ResetIcon = () => (
	<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
		<path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
		<path d="M3 3v5h5" />
	</svg>
);

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 2;
const ZOOM_STEP = 0.25;

export function Diagram({
	source,
	businessFlow,
	fitContent = false,
}: {
	source: string;
	fitContent?: boolean;
	businessFlow?: {
		spec: UiSpec;
		flow: UiSpec["flows"][number];
		update?: (spec: UiSpec) => void;
	};
}) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState<string | null>(null);
	const [zoom, setZoom] = useState(1);
	const diagramSource = draft ?? source;
	if (businessFlow)
		return <BpmnFlowPreview spec={businessFlow.spec} flow={businessFlow.flow} update={businessFlow.update} />;
	const hasDiagram = diagramSource.trim().length > 0;
	return (
		<div className={fitContent ? "spec-diagram spec-diagram-fit-content" : "spec-diagram"}>
			<div className="spec-diagram-toolbar">
				<div className="spec-diagram-actions">
					<Button variant="outline" size="sm" onClick={() => setEditing(!editing)} aria-pressed={editing}>
						{editing ? "図を閲覧" : "Mermaidを試作"}
					</Button>
					{draft !== null && (
						<Button variant="ghost" size="sm" onClick={() => setDraft(null)}>
							仕様から再生成
						</Button>
					)}
				</div>
				<fieldset className="spec-diagram-zoom" aria-label="図の拡大縮小">
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="縮小"
						title="縮小"
						disabled={!hasDiagram || zoom <= MIN_ZOOM}
						onClick={() => setZoom((current) => Math.max(MIN_ZOOM, current - ZOOM_STEP))}
					>
						<MinusIcon />
					</Button>
					<output aria-live="polite">{Math.round(zoom * 100)}%</output>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="拡大"
						title="拡大"
						disabled={!hasDiagram || zoom >= MAX_ZOOM}
						onClick={() => setZoom((current) => Math.min(MAX_ZOOM, current + ZOOM_STEP))}
					>
						<PlusIcon />
					</Button>
					<Button
						type="button"
						variant="ghost"
						size="icon"
						aria-label="倍率を100%に戻す"
						title="倍率を100%に戻す"
						disabled={zoom === 1}
						onClick={() => setZoom(1)}
					>
						<ResetIcon />
					</Button>
				</fieldset>
			</div>
			{editing && (
				<>
					<p className="spec-muted">図だけの一時編集です。仕様に保存する場合は元の定義を編集してください。</p>
					<SourceEditor label="Mermaidソース" value={draft ?? source} onChange={setDraft} />
				</>
			)}
			<MermaidFlowPreview source={diagramSource} zoom={zoom} />
		</div>
	);
}
