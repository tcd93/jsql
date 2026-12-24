namespace SqlServerBridge;

public class ConnectionBusyException(InvalidOperationException error) : InvalidOperationException(
    $"{error.Message} Wait until the running query ends, or turn on the setting " +
    "\"jSql.multipleActiveResultSets\" to run queries at the same time. This makes large results slower on remote servers.",
    error);
