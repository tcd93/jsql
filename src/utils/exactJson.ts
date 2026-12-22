const LONG_NUMBER = /\d[\d.]{15}/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

const losesDigits = (value: number, source: string): boolean => {
  const digits = source.includes(".") ? source.replace(/\.?0+$/, "") : source;
  return PLAIN_NUMBER.test(source) && digits !== String(value);
};

/**
 * Like JSON.parse, but keeps numbers that JavaScript can't hold exactly (large bigint, long
 * decimal) as strings with all their digits.
 */
export const parseExactJson = (json: string): unknown => {
  // Revivers are slow, so only use one when a long number may be present
  if (!LONG_NUMBER.test(json)) {
    return JSON.parse(json);
  }
  const reviver = (
    _key: string,
    value: unknown,
    // Not in the TypeScript lib yet; Node provides it for primitives
    context?: { source?: string },
  ): unknown =>
    typeof value === "number" &&
    context?.source !== undefined &&
    losesDigits(value, context.source)
      ? context.source
      : value;
  return JSON.parse(json, reviver);
};
