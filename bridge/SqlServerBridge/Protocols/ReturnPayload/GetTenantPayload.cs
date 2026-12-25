namespace SqlServerBridge;

using System.Text.Json.Serialization;

public class GetTenantPayload : ReturnPayload
{
    /// <summary>Null if the server doesn't name one</summary>
    [JsonPropertyName("tenantId")]
    public string? TenantId;
}
