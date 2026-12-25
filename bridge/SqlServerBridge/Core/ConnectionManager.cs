using Microsoft.Data.SqlClient;

namespace SqlServerBridge;

public class ConnectionManager : IConnectionManager, IDisposable
{
    private readonly Dictionary<string, SqlConnection> connections = [];
    private readonly object @lock = new();

    public event EventHandler<string>? ConnectionStateChange;

    public async Task<SqlConnection> CreateConnection(string connectionName, CreateConnectionParams parameters)
    {
        if (string.IsNullOrWhiteSpace(connectionName))
        {
            throw new ArgumentException("Connection name cannot be null or empty", nameof(connectionName));
        }

        SqlConnection? connection = null;
        try
        {
            connection = await CreateOrGetConnection(connectionName, parameters);
            connection.StateChange += (sender, e) => OnConnectionStateChange(sender, connectionName);
            
            lock (@lock)
            {
                connections[connectionName] = connection;
            }
            
            return connection;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"Error creating connection: {ex.Message}");
            await CleanupFailedConnection(connection);
            throw;
        }
    }

    private void OnConnectionStateChange(object? sender, string connectionName)
    {
        lock (@lock)
        {
            if (sender is SqlConnection connection && 
                connection.State == System.Data.ConnectionState.Closed)
            {
                if (connections.TryGetValue(connectionName, out var currentConnection) && 
                    currentConnection == connection)
                {
                    connections.Remove(connectionName);
                }
            }
        }
        ConnectionStateChange?.Invoke(sender, connectionName);
    }

    private async Task<SqlConnection> CreateOrGetConnection(
        string connectionName, 
        CreateConnectionParams parameters)
    {
        lock (@lock)
        {
            if (connections.TryGetValue(connectionName, out SqlConnection? existing))
            {
                if (existing.State == System.Data.ConnectionState.Open)
                {
                    return existing;
                }
                connections.Remove(connectionName);
            }
        }

        var connectionString = BuildConnectionString(parameters);
        var connection = new SqlConnection(connectionString);

        if (!string.IsNullOrWhiteSpace(parameters.AccessToken))
        {
            connection.AccessToken = parameters.AccessToken;
        }

        await connection.OpenAsync();
        return connection;
    }

    /// <summary>
    /// The server names its Microsoft Entra tenant when it asks for a token, so start a login and stop there
    /// </summary>
    public async Task<string?> GetTenant(CreateConnectionParams parameters)
    {
        string? authority = null;
        await using var connection = new SqlConnection(BuildConnectionString(parameters));
        connection.AccessTokenCallback = (login, _) =>
        {
            authority = login.Authority;
            throw new OperationCanceledException();
        };

        try
        {
            await connection.OpenAsync();
        }
        catch (SqlException) when (authority is not null)
        {
            // Stopped by the callback
        }
        return ParseTenant(authority);
    }

    /// <param name="authority">Such as https://login.windows.net/00000000-0000-0000-0000-000000000000</param>
    /// <returns>Null if it ends with a general name, such as "common"</returns>
    internal static string? ParseTenant(string? authority) =>
        Guid.TryParse(authority?.TrimEnd('/').Split('/')[^1], out var tenant) ? tenant.ToString() : null;

    private async Task CleanupFailedConnection(SqlConnection? connection)
    {
        if (connection != null)
        {
            try
            {
                await connection.CloseAsync();
                await connection.DisposeAsync();
            }
            catch
            {
                // Ignore cleanup errors
            }
        }
    }

    public SqlConnection? GetConnection(string connectionName)
    {
        lock (@lock)
        {
            if (connections.TryGetValue(connectionName, out var connection))
            {
                if (connection.State == System.Data.ConnectionState.Open)
                {
                    return connection;
                }
                connections.Remove(connectionName);
            }
            return null;
        }
    }

    public async Task CloseConnection(string connectionName)
    {
        SqlConnection? connection;
        lock (@lock)
        {
            if (!connections.TryGetValue(connectionName, out connection))
            {
                return;
            }
            connections.Remove(connectionName);
        }

        if (connection != null)
        {
            await connection.CloseAsync();
            await connection.DisposeAsync();
        }
    }

    internal static string BuildConnectionString(CreateConnectionParams parameters)
    {
        if (string.IsNullOrWhiteSpace(parameters.Host))
        {
            throw new ArgumentException("Server host cannot be null or empty", nameof(parameters));
        }
        if (parameters.Port is < 1 or > 65535)
        {
            throw new ArgumentOutOfRangeException(
                nameof(parameters),
                "Server port must be between 1 and 65535"
            );
        }

        var dataSource = parameters.Port == 1433
            ? parameters.Host
            : $"{parameters.Host},{parameters.Port}";
        SqlConnectionStringBuilder builder = new()
        {
            DataSource = dataSource,
            InitialCatalog = parameters.Database ?? "master",
            ConnectTimeout = parameters.ConnectTimeout ?? BridgeConstants.DefaultConnectTimeout,
            CommandTimeout = parameters.CommandTimeout ?? BridgeConstants.DefaultCommandTimeout,
            Encrypt = parameters.Encrypt is null
                ? SqlConnectionEncryptOption.Mandatory
                : SqlConnectionEncryptOption.Parse(parameters.Encrypt),
            TrustServerCertificate = parameters.TrustServerCertificate ?? false,
            ApplicationName = parameters.ApplicationName ?? BridgeConstants.DefaultApplicationName
        };

        // An access token is mutually exclusive with connection-string authentication modes,
        // and "Interactive" always uses one.
        if (string.IsNullOrWhiteSpace(parameters.AccessToken) &&
            parameters.Authentication != AuthenticationMethods.ActiveDirectoryInteractive)
        {
            if (parameters.Authentication == AuthenticationMethods.ActiveDirectoryDefault)
            {
                builder.Authentication = SqlAuthenticationMethod.ActiveDirectoryDefault;
            }
            else if (parameters.Authentication == AuthenticationMethods.IntegratedSecurity ||
                     (string.IsNullOrEmpty(parameters.Authentication) &&
                      string.IsNullOrEmpty(parameters.Username) &&
                      string.IsNullOrEmpty(parameters.Password)))
            {
                builder.IntegratedSecurity = true;
                if (!string.IsNullOrEmpty(parameters.ServerSPN))
                {
                    builder.ServerSPN = parameters.ServerSPN;
                }
            }
            else
            {
                if (!string.IsNullOrEmpty(parameters.Username))
                {
                    builder.UserID = parameters.Username;
                }
                if (!string.IsNullOrEmpty(parameters.Password))
                {
                    builder.Password = parameters.Password;
                }
            }
        }

        builder.Pooling = false;
        if (Enum.TryParse<ApplicationIntent>(
            parameters.ApplicationIntent,
            ignoreCase: true,
            out var applicationIntent))
        {
            builder.ApplicationIntent = applicationIntent;
        }
        // Allows several queries at once, but the server then waits for a confirmation after every few packets,
        // which is slow over a network
        builder.MultipleActiveResultSets = parameters.MultipleActiveResultSets;

        return builder.ConnectionString;
    }

    public void Dispose()
    {
        GC.SuppressFinalize(this);
        foreach (var connection in connections.Values)
        {
            connection.Close();
            connection.Dispose();
        }
        connections.Clear();
    }
}
