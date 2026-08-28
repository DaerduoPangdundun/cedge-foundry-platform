# AIP Omni and Speech Model Architecture

## Decision

Omni models use the explicit `omni` model kind. They remain part of the conversational LLM family for default-model selection, AIP Logic bindings, and OpenAI-compatible `/chat/completions` execution; no separate top-level Omni page is introduced.

Text-to-speech models use the independent `speech` kind. They have their own default binding, endpoint, credentials, access checks, and runtime resolver.

This keeps selection semantics stable:

- `chat`: text-oriented LLM inference through `/chat/completions`
- `omni`: governed multimodal inference through `/chat/completions`, with explicit media capabilities
- `embedding`: vector generation through `/embeddings` or a configured adapter path
- `speech`: text-to-speech generation through `/audio/speech`

## Omni contract

An Omni model is registered as `kind: "omni"` with the capabilities it actually supports:

```json
{
  "id": "minicpm-o-4.5-awq",
  "kind": "omni",
  "provider": "openai_compatible",
  "providerConnectionId": "openai_compatible-omni",
  "model": "MiniCPM-o-4_5-awq",
  "apiBase": "https://omni.example.com/v1",
  "capabilities": ["chat", "vision", "audio_input", "video"]
}
```

The agent transport accepts OpenAI-compatible content parts for `text`, `image_url`, `input_audio`, `audio_url`, and `video_url`. Existing callers that send a string `content` remain unchanged. A caller may request text/audio output with `modalities` and an `audio` voice/format object; an audio-bearing assistant response is returned as structured audio metadata.

The transport does not infer capabilities. The registered model is the governance source of truth, and product surfaces should only expose input/output modes declared by that model.

## Speech contract

A speech model is registered independently:

```json
{
  "id": "cosyvoice-tts",
  "kind": "speech",
  "provider": "openai_compatible",
  "providerConnectionId": "openai_compatible-speech",
  "model": "CosyVoice-300M-SFT",
  "apiBase": "https://speech.example.com/v1",
  "apiPath": "/audio/speech",
  "capabilities": ["speech_synthesis"],
  "speech": {
    "defaultVoice": "中文女",
    "responseFormat": "wav",
    "speed": 1
  }
}
```

The provider receives:

```json
{
  "model": "CosyVoice-300M-SFT",
  "input": "要合成的文本",
  "voice": "中文女",
  "speed": 1,
  "response_format": "wav"
}
```

The runtime returns binary audio plus its content type, selected model, voice, and response format. It does not turn binary audio into JSON or store generated audio implicitly.

## Governance and persistence

- Omni is separately identifiable in the registry, while sharing `defaultChatModelId`, the `aip_logic_chat` binding, and the `openai_chat` endpoint protocol with chat models.
- Omni provider connections default to a `-omni` id so their endpoint and credentials do not accidentally inherit from a text-only connection.
- Speech has `defaultSpeechModelId` and the `speech_synthesis` model-resource binding.
- The model-resource endpoint protocol is `openai_speech`.
- Speech credentials can be stored on the speech model or its speech-specific provider connection. The default provider connection id includes `-speech` so a chat provider credential is not inherited accidentally.
- API keys remain secret references. They are never returned to the browser.
- Draft probes use unsaved settings, while stored credential references continue to come from the persisted control plane.

## Endpoint setup

For the current FRP deployment:

- Omni provider API base: `https://omni.example.com/v1`
- Speech provider API base: `https://speech.example.com/v1`
- Speech API path: `/audio/speech`

Health endpoints are operational checks only and remain outside the OpenAI-compatible API base:

- `https://omni.example.com/health`
- `https://speech.example.com/health`

Credentials must be entered through AIP model/provider credential controls. They must not be committed in settings, documentation, or environment examples.

## Acceptance criteria

1. A text-only chat model continues to send string message content unchanged.
2. An `omni` model can be selected as the default conversational model and sends multimodal content parts without flattening or dropping binary data URLs.
3. Audio output metadata from an Omni response is preserved.
4. A speech model survives AIP settings to model-resource-registry round trips without losing its default binding or speech options.
5. Speech calls send bearer authorization and the OpenAI-compatible speech body, then return binary audio.
6. Chat and speech provider credentials remain independent unless an administrator explicitly binds them to the same connection.
