import { Diagram as ElanorDiagram } from "@earendil-works/elanor-markdown/react";

export function MermaidFlowPreview({ source, zoom }: { source: string; zoom: number }) {
	const trimmed = source.trim();
	if (!trimmed) {
		return <div className="spec-flow-empty">この段階のフローはまだ定義されていません。</div>;
	}
	return (
		<div className="spec-flow-render">
			<section
				className="spec-flow-canvas"
				aria-label="図の表示領域"
				data-zoom={zoom === 1 ? undefined : String(Math.round(zoom * 100))}
			>
				<ElanorDiagram source={trimmed} label="図の表示領域" />
			</section>
		</div>
	);
}
