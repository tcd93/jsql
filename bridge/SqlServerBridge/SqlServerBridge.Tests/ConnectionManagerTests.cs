using Microsoft.Data.SqlClient;
using Xunit;

namespace SqlServerBridge.Tests;

public class ConnectionManagerTests
{
    [Theory]
    [InlineData("https://login.windows.net/7bd9ea83-0000-0000-0000-b923a5cfbb06", "7bd9ea83-0000-0000-0000-b923a5cfbb06")]
    [InlineData("https://login.windows.net/7bd9ea83-0000-0000-0000-b923a5cfbb06/", "7bd9ea83-0000-0000-0000-b923a5cfbb06")]
    [InlineData("https://login.windows.net/common", null)]
    [InlineData(null, null)]
    public void ParseTenant_FindsTenantInAuthority(string? authority, string? tenantId) =>
        Assert.Equal(tenantId, ConnectionManager.ParseTenant(authority));

    [Fact]
    public void BuildConnectionString_WithActiveDirectoryInteractive_AppliesOptions()
    {
        var parameters = new CreateConnectionParams
        {
            Authentication = AuthenticationMethods.ActiveDirectoryInteractive,
            Host = "jsql-extension-test.database.windows.net",
            Database = "jsql",
            Port = 1433,
            ConnectTimeout = 30,
            CommandTimeout = 30,
            Encrypt = "Mandatory",
            TrustServerCertificate = true,
            ApplicationName = "vscode-mssql",
            ApplicationIntent = "ReadWrite"
        };

        var result = ConnectionManager.BuildConnectionString(parameters);
        var builder = new SqlConnectionStringBuilder(result);

        // The keyword can't be combined with the callback that finds the tenant
        Assert.Equal(SqlAuthenticationMethod.NotSpecified, builder.Authentication);
        Assert.Equal(
            "jsql-extension-test.database.windows.net",
            builder.DataSource
        );
        Assert.Equal("jsql", builder.InitialCatalog);
        Assert.True(builder.Encrypt);
        Assert.False(builder.Pooling);
        Assert.False(builder.MultipleActiveResultSets);
        Assert.Empty(builder.UserID);
        Assert.Empty(builder.Password);
    }

    [Fact]
    public void BuildConnectionString_WithAccessToken_OmitsAuthenticationKeyword()
    {
        const string accessToken = "sql-resource-token";
        var parameters = new CreateConnectionParams
        {
            Authentication = AuthenticationMethods.ActiveDirectoryInteractive,
            AccessToken = accessToken,
            Host = "jsql-extension-test.database.windows.net",
            Database = "jsql",
            Port = 1433
        };

        var result = ConnectionManager.BuildConnectionString(parameters);
        var builder = new SqlConnectionStringBuilder(result);
        using var connection = new SqlConnection(result)
        {
            AccessToken = parameters.AccessToken
        };

        Assert.Equal(SqlAuthenticationMethod.NotSpecified, builder.Authentication);
        Assert.Empty(builder.UserID);
        Assert.Empty(builder.Password);
        Assert.Equal(accessToken, connection.AccessToken);
    }

    [Fact]
    public void BuildConnectionString_WithActiveDirectoryDefault_UsesDefaultAuthentication()
    {
        var parameters = new CreateConnectionParams
        {
            Authentication = AuthenticationMethods.ActiveDirectoryDefault,
            Host = "jsql-extension-test.database.windows.net",
            Port = 1433
        };

        var result = ConnectionManager.BuildConnectionString(parameters);
        var builder = new SqlConnectionStringBuilder(result);

        Assert.Equal(
            SqlAuthenticationMethod.ActiveDirectoryDefault,
            builder.Authentication
        );
    }

    [Fact]
    public void BuildConnectionString_WithSqlAuthentication_AppliesOptions()
    {
        var parameters = new CreateConnectionParams
        {
            Host = "sql.example.com",
            Database = "app",
            Authentication = "Sql Password",
            Username = "app-user",
            Password = "secret"
        };

        var result = ConnectionManager.BuildConnectionString(parameters);
        var builder = new SqlConnectionStringBuilder(result);

        Assert.False(builder.MultipleActiveResultSets);
        Assert.Equal("app-user", builder.UserID);
        Assert.Equal("secret", builder.Password);
    }

    [Fact]
    public void BuildConnectionString_WithoutConnectionString_AppliesOptions()
    {
        var parameters = new CreateConnectionParams
        {
            Host = "sql.example.com",
            Port = 1433,
            Authentication = AuthenticationMethods.ActiveDirectoryInteractive
        };

        var result = ConnectionManager.BuildConnectionString(parameters);
        var builder = new SqlConnectionStringBuilder(result);

        Assert.False(builder.MultipleActiveResultSets);
        Assert.Equal("sql.example.com", builder.DataSource);
        Assert.Equal(SqlAuthenticationMethod.NotSpecified, builder.Authentication);
    }

    [Theory]
    [InlineData(null, "Mandatory")]
    [InlineData("Mandatory", "Mandatory")]
    [InlineData("Optional", "Optional")]
    [InlineData("Strict", "Strict")]
    public void BuildConnectionString_AppliesEncryption(string? encrypt, string expected)
    {
        var parameters = new CreateConnectionParams { Host = "sql.example.com", Encrypt = encrypt };

        var builder = new SqlConnectionStringBuilder(ConnectionManager.BuildConnectionString(parameters));

        Assert.Equal(SqlConnectionEncryptOption.Parse(expected), builder.Encrypt);
        Assert.False(builder.TrustServerCertificate);
    }

    [Fact]
    public void BuildConnectionString_WithMars_EnablesIt()
    {
        var parameters = new CreateConnectionParams { Host = "sql.example.com", MultipleActiveResultSets = true };

        var builder = new SqlConnectionStringBuilder(ConnectionManager.BuildConnectionString(parameters));

        Assert.True(builder.MultipleActiveResultSets);
    }

    [Fact]
    public void BuildConnectionString_WithApplicationIntent_AppliesIt()
    {
        var parameters = new CreateConnectionParams
        {
            Host = "sql.example.com",
            Port = 1433,
            ApplicationIntent = "ReadOnly"
        };

        var result = ConnectionManager.BuildConnectionString(parameters);
        var builder = new SqlConnectionStringBuilder(result);

        Assert.Equal(ApplicationIntent.ReadOnly, builder.ApplicationIntent);
    }
}
