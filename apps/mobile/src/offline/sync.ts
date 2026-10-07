import NetInfo from "@react-native-community/netinfo";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { ApiError, apiRequest, getErrorMessage } from "@/api/client";
import { useAuth } from "@/auth";
import {
  deleteCommand,
  listSyncableCommands,
  type PendingCommandStatus,
  updateCommand,
} from "@/offline/database";

const activeOrganizations = new Set<string>();

export function classifySyncFailure(error: unknown): PendingCommandStatus {
  if (
    error instanceof ApiError &&
    error.code === "http" &&
    error.status !== null &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 401
  ) {
    return "conflict";
  }
  return "failed";
}

export async function syncPendingCommands(
  organizationId: string,
): Promise<number> {
  if (activeOrganizations.has(organizationId)) {
    return 0;
  }
  activeOrganizations.add(organizationId);
  let synchronized = 0;

  try {
    const commands = await listSyncableCommands(organizationId);
    for (const command of commands) {
      await updateCommand(command.id, "syncing", null);
      try {
        const response = await apiRequest<unknown>(command.route, {
          method: command.method,
          body: JSON.parse(command.payload) as unknown,
        });
        if (command.route === "/sales/orders") {
          if (
            !response ||
            typeof response !== "object" ||
            !("id" in response) ||
            typeof response.id !== "string"
          ) {
            throw new ApiError("Não foi possível identificar a venda criada.", {
              code: "invalid_response",
            });
          }
          await apiRequest(`/sales/orders/${response.id}/confirm`, {
            method: "POST",
          });
        }
        await deleteCommand(command.id);
        synchronized += 1;
      } catch (error) {
        await updateCommand(
          command.id,
          classifySyncFailure(error),
          getErrorMessage(error),
          true,
        );
        if (
          !(error instanceof ApiError) ||
          error.code === "network" ||
          error.code === "timeout" ||
          error.status === 401
        ) {
          break;
        }
      }
    }
  } finally {
    activeOrganizations.delete(organizationId);
  }
  return synchronized;
}

export function OnlineSync(): null {
  const { session } = useAuth();
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!session) {
      return undefined;
    }
    const run = async (
      isConnected: boolean | null,
      isInternetReachable: boolean | null,
    ) => {
      if (!isConnected || isInternetReachable === false) {
        return;
      }
      const count = await syncPendingCommands(session.user.organizationId);
      if (count > 0) {
        await queryClient.invalidateQueries();
      }
    };

    void NetInfo.fetch().then((state) =>
      run(state.isConnected, state.isInternetReachable),
    );
    return NetInfo.addEventListener((state) => {
      void run(state.isConnected, state.isInternetReachable);
    });
  }, [queryClient, session]);

  return null;
}
