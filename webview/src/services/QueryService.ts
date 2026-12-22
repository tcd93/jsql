import { ExecuteStreamingQueryMessage } from "@src/types";
import { useEditorStore } from "../store/editorStore";
import { getVSCodeAPI } from "../utils/vscode";

const vscode = getVSCodeAPI();

/** @param prefix Sent before the query, but not shown as part of it */
export const executeQuery = async (
  specificQuery?: string,
  prefix = "",
): Promise<void> => {
  const { content } = useEditorStore.getState();
  const queryToExecute = specificQuery ?? content;

  if (!queryToExecute.trim()) {
    return;
  }

  // Post message to JSqlEditorProvider for streaming execution
  const message: ExecuteStreamingQueryMessage = {
    type: "wv.executeStreamingQuery",
    payload: {
      query: queryToExecute,
      prefix,
    },
  };
  vscode.postMessage(message);
};
