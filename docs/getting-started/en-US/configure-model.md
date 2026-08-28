# Configure a language model

**English** · [简体中文](../configure-model.md) · [繁體中文（香港）](../zh-HK/configure-model.md) · [Deutsch](../de-DE/configure-model.md) · [Français](../fr-FR/configure-model.md)

Model configuration has two layers. A provider connection stores the API endpoint and authentication method; a model registration stores the model ID, capabilities, and runtime parameters. Multiple models can reuse one provider connection.

## Prerequisites

- Your account can manage AIP models and credentials in Control Panel.
- You have a valid provider endpoint, model ID, and API key.
- You have chosen whether the credential belongs to the current account or is shared by platform administrators.

## 1. Configure a provider connection

1. Open **Control Panel → AIP Models & Credentials → Models & Credentials**.
2. Select **Add provider**.
3. Enter the model type, display name, provider type, and API base URL.
4. Choose an authentication method and enter the provider API key when required.
5. Choose the credential scope and select **Save key**.

![Add a model provider connection](../images/configure-model-01-provider.png)

Security requirements:

- Store keys only in the platform credential store. Never place them in Git, Markdown, screenshots, browser URLs, or ordinary configuration files.
- The platform does not return saved key plaintext to the browser.
- If saving returns `strong authentication enrollment is required`, the current account does not satisfy the strong-authentication policy. Enrol MFA or a passkey in the organization authentication settings, sign in again, and retry. Contact a platform administrator if you cannot change this setting.

## 2. Register a chat model

1. Open **LLM Models**.
2. Select **Add chat model**.
3. Enter a display name and a platform-unique model ID.
4. Select the provider connection and enter the provider's model name.
5. Normally inherit the provider connection. Use a model-level endpoint or key override only for separate billing, rate limits, or network environments.
6. Configure the context window, maximum output, and capabilities according to provider documentation.
7. Save the model and optionally make it the default.

![Register a chat model](../images/configure-model-02-model.png)

## 3. Verify the configuration

1. Select **Test LLM connection** on the provider page.
2. Run a model test with a short prompt that contains no sensitive data.
3. Check the response body, model name, latency, and provider error details—not only the HTTP status.
4. Open the AIP feature that will use the model and confirm the model and tenant scope.
5. Review the audit log and confirm that the request belongs to the intended account and project.

> A platform API key lets external software access Cedge APIs. A model-provider key lets Cedge call a model service. They are different credentials and must not be substituted for one another.

[Back to guided tutorials](README.md)
