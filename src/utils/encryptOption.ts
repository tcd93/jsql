import type { EncryptOption } from "../types";

/** Reads the values that connection strings and settings use, undefined if there is none */
export const parseEncryptOption = (
  value: unknown,
): EncryptOption | undefined => {
  if (value === undefined || value === null || value === "") {
    return undefined;
  }
  switch (String(value).toLowerCase()) {
    case "strict":
      return "Strict";
    case "false":
    case "no":
    case "optional":
      return "Optional";
    default:
      return "Mandatory";
  }
};
