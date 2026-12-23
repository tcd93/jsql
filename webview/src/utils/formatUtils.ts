/**
 * Utility functions for formatting cell values and numbers based on data types
 */

/**
 * Checks if a data type is numeric
 */
export const isNumericType = (dataType?: string): boolean => {
  if (!dataType) {
    return false;
  }
  const normalizedType = dataType.toLowerCase();
  return (
    normalizedType === "int" ||
    normalizedType === "integer" ||
    normalizedType === "bigint" ||
    normalizedType === "tinyint" ||
    normalizedType === "smallint" ||
    normalizedType === "decimal" ||
    normalizedType === "numeric" ||
    normalizedType === "money" ||
    normalizedType === "smallmoney" ||
    normalizedType === "float" ||
    normalizedType === "real" ||
    normalizedType === "double" ||
    // .NET names that the bridge passes on for tinyint, smallint and real
    normalizedType === "byte" ||
    normalizedType === "int16" ||
    normalizedType === "single" ||
    // PostgreSQL names
    normalizedType === "int2" ||
    normalizedType === "int4" ||
    normalizedType === "int8" ||
    normalizedType === "float4" ||
    normalizedType === "float8"
  );
};

/**
 * Formats a number value based on its data type
 * Used for consistent number formatting across the application
 */
export const formatNumber = (value: number, dataType?: string): string => {
  if (!dataType) {
    return value.toLocaleString("en-US");
  }

  const normalizedType = dataType.toLowerCase();

  switch (normalizedType) {
    // Integer types
    case "int":
    case "integer":
    case "bigint":
    case "tinyint":
    case "smallint":
      return String(value);

    // Decimal/Numeric types (2 decimal places)
    case "decimal":
    case "numeric":
    case "money":
    case "smallmoney":
      return value.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });

    // Floating point types (4 decimal places)
    case "float":
    case "real":
    case "double":
      return value.toLocaleString("en-US", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 4,
      });

    default:
      return value.toLocaleString("en-US");
  }
};

// SQL Server decimals have up to 38 fraction digits
const exactDecimal = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 38,
});
const exactFloat = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 38,
});

/** Drops a fraction's trailing zeros: ".1200" -> ".12", ".000" -> "" */
const trimFraction = (fraction = ""): string => fraction.replace(/\.?0+$/, "");

export const formatDuration = (ms: number): string =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;

export const formatCell = (
  value: unknown,
  dataType?: string
): string | null => {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "object") {
    return JSON.stringify(value);
  }

  if (!dataType) {
    return String(value);
  }

  const normalizedType = dataType.toLowerCase();
  const stringValue = String(value);

  switch (normalizedType) {
    // Cells show every digit; `formatNumber` rounds and is only for calculated totals
    case "decimal":
    case "numeric":
    case "money":
    case "smallmoney":
      // Intl formats numeric strings without converting them to a lossy number
      return exactDecimal.format(stringValue as Intl.StringNumericLiteral);

    case "float":
    case "real":
    case "double":
      return stringValue.includes("e")
        ? stringValue
        : exactFloat.format(stringValue as Intl.StringNumericLiteral);

    // Date types
    case "date":
      // SQL dates are calendar values, not instants in a timezone.
      return stringValue.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? stringValue;

    // DateTime types
    case "datetime":
    case "datetime2":
    case "smalldatetime":
    case "timestamp":
    {
      // SQL Server DateTime values have no timezone; preserve their wall-clock time.
      const dateTimeParts = stringValue.match(
        /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(\.\d+)?$/,
      );
      if (dateTimeParts) {
        return `${dateTimeParts[1]} ${dateTimeParts[2]}${trimFraction(dateTimeParts[3])}`;
      }

      if (/[zZ]|[+-]\d{2}:\d{2}$/.test(stringValue)) {
        const date = new Date(stringValue);
        if (Number.isNaN(date.getTime())) {
          return stringValue;
        }

        const pad = (part: number): string => String(part).padStart(2, "0");
        return `${String(date.getFullYear()).padStart(4, "0")}-${pad(
          date.getMonth() + 1,
        )}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(
          date.getMinutes(),
        )}:${pad(date.getSeconds())}${trimFraction(
          /\.\d+/.exec(stringValue)?.[0],
        )}`;
      }

      try {
        const date = new Date(stringValue);
        return date
          .toISOString()
          .replace("T", " ")
          .replace(/\.\d{3}Z$/, ""); // yyyy-mm-dd hh:mm:ss format
      } catch {
        return stringValue;
      }
    }

    // Time type
    case "time":
      try {
        // Handle time format (HH:mm:ss)
        if (stringValue.match(/^\d{2}:\d{2}:\d{2}/)) {
          return stringValue;
        }
        const date = new Date(stringValue);
        return date.toLocaleTimeString("en-US");
      } catch {
        return stringValue;
      }

    // Boolean type
    case "bit":
      return value === true ||
        value === 1 ||
        stringValue.toLowerCase() === "true"
        ? "true"
        : "false";

    // String and other types
    default:
      return stringValue;
  }
};

/** e.g. "22:41:07" */
export const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  const time = date.toLocaleTimeString("en-GB");
  // Saved results can be from another day
  return date.toDateString() === new Date().toDateString()
    ? time
    : `${date.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${time}`;
};
