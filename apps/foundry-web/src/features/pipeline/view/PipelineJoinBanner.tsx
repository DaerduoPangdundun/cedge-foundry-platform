import { Button, Icon } from "@blueprintjs/core";
import type { I18nApi } from "../../../i18n";
import { nodeIcon } from "../graph/pipelineGraphUtils";
import type { PipelineNode } from "../core/pipelineTypes";

export function PipelineJoinBanner({
  i18n,
  joinLeftNode,
  joinRightNode,
  onCancel,
  onStart
}: {
  i18n: I18nApi;
  joinLeftNode: PipelineNode;
  joinRightNode: PipelineNode | null;
  onCancel: () => void;
  onStart: () => void;
}) {
  return (
    <div className="pipeline-join-banner pipeline-canvas-floating-ui" role="status">
      <div className="pipeline-join-copy">
        <strong>{i18n.t("pipeline.join.selectAnother")}</strong>
        <div className="pipeline-join-sides">
          <span>
            {i18n.t("pipeline.join.left")}:
            {" "}
            <Icon icon={nodeIcon(joinLeftNode.kind) as never} />
            {joinLeftNode.label}
          </span>
          <span>
            {i18n.t("pipeline.join.right")}:
            {" "}
            {joinRightNode ? (
              <>
                <Icon icon={nodeIcon(joinRightNode.kind) as never} />
                {joinRightNode.label}
              </>
            ) : i18n.t("pipeline.join.selectOnGraph")}
          </span>
        </div>
      </div>
      <Button disabled={!joinRightNode} intent="primary" onClick={onStart} small>
        {i18n.t("pipeline.join.start")}
      </Button>
      <Button aria-label={i18n.t("common.cancel")} icon="cross" minimal onClick={onCancel} small />
    </div>
  );
}
