namespace SqlServerBridge.Handlers;

public class GetTenantHandler(IConnectionManager connectionManager) : IRequestHandler
{
    public async IAsyncEnumerable<ReturnPayload> HandleAsync(BridgeCommandParams param)
    {
        if (param is not CreateConnectionParams createParams)
        {
            throw new InvalidOperationException($"Invalid parameter type for GetTenantHandler: {param.GetType().Name}");
        }

        GetTenantPayload response;
        try
        {
            response = new GetTenantPayload { TenantId = await connectionManager.GetTenant(createParams) };
        }
        catch (Exception ex)
        {
            response = new GetTenantPayload
            {
                Error = BridgeError.FromCode(CreateConnectionHandler.GetErrorCode(ex), ex.Message)
            };
        }
        yield return response;
    }
}
