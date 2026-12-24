namespace SqlServerBridge;

/// <summary>
/// Standardized error codes for bridge operations
/// </summary>
public enum BridgeErrorCode
{
    CREATE_CONNECTION_ERROR,
    UNTRUSTED_CERTIFICATE,
    CLOSE_CONNECTION_ERROR,
    CANCEL_QUERY_ERROR,
    EXECUTE_QUERY_ERROR
}

