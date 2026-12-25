using System.Security.Authentication;
using Microsoft.Data.SqlClient;

namespace SqlServerBridge.Handlers;

public class CreateConnectionHandler(IConnectionManager connectionManager) : IRequestHandler
{
    public async IAsyncEnumerable<ReturnPayload> HandleAsync(BridgeCommandParams param)
    {
        if (param is not CreateConnectionParams createParams)
        {
            throw new InvalidOperationException($"Invalid parameter type for CreateConnectionHandler: {param.GetType().Name}");
        }

        CreateConnectionPayload? response;

        try
        {
            await connectionManager.CreateConnection(createParams.ConnectionName, createParams);
            response = new CreateConnectionPayload { Success = true };
        }
        catch (Exception ex)
        {
            response = new CreateConnectionPayload
            {
                Success = false,
                Error = BridgeError.FromCode(GetErrorCode(ex), ex.Message)
            };
        }

        if (response != null)
            yield return response;
    }

    internal static BridgeErrorCode GetErrorCode(Exception exception) =>
        // Windows reports a certificate that is untrusted, expired or for another host by number
        exception is SqlException { Number: -2146893019 or -2146893016 or -2146893022 }
            or SqlException { InnerException: AuthenticationException }
            ? BridgeErrorCode.UNTRUSTED_CERTIFICATE
            : exception is SqlException { Number: 18456 }
                ? BridgeErrorCode.LOGIN_FAILED
                : BridgeErrorCode.CREATE_CONNECTION_ERROR;
}

