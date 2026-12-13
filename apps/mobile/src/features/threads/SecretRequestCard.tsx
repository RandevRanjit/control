import {
  SECRET_REQUEST_DEFAULT_PLACEHOLDER,
  SECRET_REQUEST_PRIVACY_NOTE,
  secretRequestAnswerInput,
  type SecretRequestRememberDraft,
  secretRequestDisplay,
  secretRequestFailureMessage,
  type SecretRequestItem,
} from "@control/client-runtime/secret-request";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@control/client-runtime/state/runtime";
import type { EnvironmentId, OrchestrationV2ProjectedTurnItem } from "@control/contracts";
import { useRef, useState } from "react";
import { Pressable, View, type ColorValue } from "react-native";

import { SymbolView, type AppSymbolName } from "../../components/AppSymbol";
import { ThemedSwitch } from "../../components/ThemedSwitch";
import { AppText as Text, AppTextInput as TextInput } from "../../components/AppText";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { RequestActionButton } from "./RequestActionButton";

/**
 * Feed card for a secret an agent asked the user for. The typed value lives
 * only in this component's state and the RPC payload: it is never logged,
 * alerted, or persisted, and the field clears once the answer is sent.
 */
const LOCK_SYMBOL: AppSymbolName = { ios: "lock", android: "lock" };
const PRIVATE_SYMBOL: AppSymbolName = { ios: "checkmark.shield", android: "lock" };

export function SecretRequestCard(props: {
  readonly environmentId: EnvironmentId;
  readonly projectedItem: OrchestrationV2ProjectedTurnItem;
  readonly iconColor: ColorValue;
}) {
  const { item, visibility } = props.projectedItem;
  if (item.type !== "secret_request") return null;
  const display = secretRequestDisplay(item, visibility);
  if (display.kind === "pending") {
    return (
      <PendingSecretRequestForm
        environmentId={props.environmentId}
        item={item}
        iconColor={props.iconColor}
      />
    );
  }
  const icon: AppSymbolName =
    display.kind === "pending-elsewhere"
      ? LOCK_SYMBOL
      : display.outcome === "saved"
        ? "checkmark"
        : "minus";
  return (
    <View className="mb-3 min-h-9 flex-row items-center gap-2 px-1">
      <SymbolView name={icon} size={13} tintColor={props.iconColor} type="monochrome" />
      <Text className="flex-1 font-sans text-sm text-foreground-muted" numberOfLines={2}>
        {item.label} · {display.label}
      </Text>
    </View>
  );
}

function PendingSecretRequestForm(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly iconColor: ColorValue;
}) {
  const { item } = props;
  const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "answer secret request",
    // The failure cause holds the request; keep it out of the console.
    reportFailure: false,
    reportDefect: false,
  });
  const [secret, setSecret] = useState("");
  const [remember, setRemember] = useState<SecretRequestRememberDraft | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Submit then a tap can both run before a re-render; this guard is synchronous.
  const inFlight = useRef(false);

  const save = { type: "save", secret, remember: remember ?? undefined } as const;
  const canSave = !submitting && secretRequestAnswerInput(item, save) !== null;
  const editRemember = (patch: Partial<SecretRequestRememberDraft>) =>
    setRemember((current) => (current === null ? current : { ...current, ...patch }));

  const send = async (reply: Parameters<typeof secretRequestAnswerInput>[1]) => {
    const input = secretRequestAnswerInput(item, reply);
    if (input === null || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await answer({ environmentId: props.environmentId, input }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Success") {
      // The card switches to its answered row once the item updates.
      setSecret("");
      return;
    }
    if (!isAtomCommandInterrupted(result)) {
      setError(secretRequestFailureMessage(squashAtomCommandFailure(result)));
    }
  };

  // Same hierarchy as web: what is asked, why, the field, then the promise
  // about where the value goes.
  return (
    <View className="mb-3 gap-3 rounded-[20px] border border-border bg-card-alt p-4">
      <View className="gap-1">
        <Text className="font-control-bold text-base text-foreground">{item.label}</Text>
        {item.reason.trim() ? (
          <Text className="font-sans text-sm leading-5 text-foreground-muted">{item.reason}</Text>
        ) : null}
      </View>
      <TextInput
        accessibilityLabel={item.label}
        placeholder={item.placeholder ?? SECRET_REQUEST_DEFAULT_PLACEHOLDER}
        value={secret}
        onChangeText={setSecret}
        editable={!submitting}
        secureTextEntry
        autoCorrect={false}
        autoCapitalize="none"
        autoComplete="off"
        textContentType="none"
        importantForAutofill="no"
        spellCheck={false}
        returnKeyType="done"
        onSubmitEditing={() => void send(save)}
      />
      {error !== null ? (
        <Text
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          className="font-sans text-sm text-danger-foreground"
        >
          {error}
        </Text>
      ) : null}
      <View className="flex-row items-center justify-between gap-3">
        <Text className="flex-1 font-sans text-sm text-foreground-muted">
          Keep it in the vault, so later threads have it
        </Text>
        <ThemedSwitch
          accessibilityLabel="Keep in the vault"
          value={remember !== null}
          disabled={submitting}
          onValueChange={(keep) => setRemember(keep ? { name: "", hosts: "", envVar: "" } : null)}
        />
      </View>
      {remember !== null ? (
        <View className="gap-2">
          <TextInput
            accessibilityLabel="Name"
            placeholder="Name, such as github"
            value={remember.name}
            onChangeText={(name) => editRemember({ name })}
            editable={!submitting}
            autoCorrect={false}
            autoCapitalize="none"
            spellCheck={false}
          />
          <TextInput
            accessibilityLabel="Hosts"
            placeholder="Hosts, such as api.github.com"
            value={remember.hosts}
            onChangeText={(hosts) => editRemember({ hosts })}
            editable={!submitting}
            autoCorrect={false}
            autoCapitalize="none"
            keyboardType="url"
            spellCheck={false}
          />
          <TextInput
            accessibilityLabel="Variable"
            placeholder="Variable, such as GH_TOKEN"
            value={remember.envVar}
            onChangeText={(envVar) => editRemember({ envVar })}
            editable={!submitting}
            autoCorrect={false}
            autoCapitalize="characters"
            spellCheck={false}
          />
        </View>
      ) : null}
      <RequestActionButton
        label="Save securely"
        disabled={!canSave}
        onPress={() => void send(save)}
      />
      <View className="flex-row items-center justify-between gap-2">
        <View className="flex-1 flex-row items-center gap-1.5">
          <SymbolView
            name={PRIVATE_SYMBOL}
            size={13}
            tintColor={props.iconColor}
            type="monochrome"
          />
          <Text className="flex-1 font-sans text-xs text-foreground-muted">
            {SECRET_REQUEST_PRIVACY_NOTE}
          </Text>
        </View>
        {/* Quiet like the web card's: the field and Save are the action. */}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: submitting }}
          disabled={submitting}
          hitSlop={8}
          className="px-1 py-1 active:opacity-60 disabled:opacity-50"
          onPress={() => void send({ type: "decline" })}
        >
          <Text className="font-sans text-xs text-foreground-muted">Decline</Text>
        </Pressable>
      </View>
    </View>
  );
}
