# Configurer un modèle de langage

[English](../en-US/configure-model.md) · [简体中文](../configure-model.md) · [繁體中文（香港）](../zh-HK/configure-model.md) · [Deutsch](../de-DE/configure-model.md) · **Français**

La configuration comporte deux niveaux. Une connexion fournisseur stocke le point de terminaison API et l'authentification ; un enregistrement de modèle stocke l'identifiant, les capacités et les paramètres d'exécution. Plusieurs modèles peuvent partager une même connexion.

## Prérequis

- Votre compte peut gérer les modèles AIP et les identifiants dans le Control Panel.
- Vous disposez d'un point de terminaison, d'un identifiant de modèle et d'une clé API valides.
- Vous avez choisi si l'identifiant appartient au compte actuel ou doit être partagé par les administrateurs de la plateforme.

## 1. Configurer une connexion fournisseur

1. Ouvrez **Control Panel → Modèles et identifiants AIP → Modèles et identifiants**.
2. Sélectionnez **Ajouter un fournisseur**.
3. Renseignez le type de modèle, le nom affiché, le type de fournisseur et l'URL de base de l'API.
4. Choisissez l'authentification et saisissez la clé API du fournisseur si nécessaire.
5. Choisissez la portée de l'identifiant, puis sélectionnez **Enregistrer la clé**.

![Ajouter une connexion fournisseur](../images/configure-model-01-provider.png)

Exigences de sécurité :

- Stockez les clés uniquement dans le coffre d'identifiants de la plateforme, jamais dans Git, Markdown, une capture, une adresse de navigateur ou un fichier de configuration ordinaire.
- La plateforme ne renvoie pas au navigateur la valeur en clair d'une clé enregistrée.
- Si l'enregistrement renvoie `strong authentication enrollment is required`, le compte ne satisfait pas encore la politique d'authentification forte. Enregistrez une MFA ou une clé d'accès (passkey) dans les paramètres d'authentification de l'organisation, reconnectez-vous, puis réessayez. Contactez un administrateur si vous ne pouvez pas modifier ce réglage.

## 2. Enregistrer un modèle de dialogue

1. Ouvrez **Modèles LLM**.
2. Sélectionnez **Ajouter un modèle de dialogue**.
3. Saisissez un nom affiché et un identifiant unique dans la plateforme.
4. Sélectionnez la connexion fournisseur, puis saisissez le nom du modèle chez le fournisseur.
5. Héritez normalement de la connexion fournisseur. N'utilisez un point de terminaison ou une clé propre au modèle que pour une facturation, des limites ou un réseau distincts.
6. Configurez la fenêtre de contexte, la sortie maximale et les capacités d'après la documentation du fournisseur.
7. Enregistrez le modèle et définissez-le éventuellement comme modèle par défaut.

![Enregistrer un modèle de dialogue](../images/configure-model-02-model.png)

## 3. Vérifier la configuration

1. Sélectionnez **Tester la connexion LLM** sur la page du fournisseur.
2. Testez le modèle avec une courte invite sans donnée sensible.
3. Vérifiez le contenu de la réponse, le nom du modèle, la latence et les erreurs du fournisseur, pas uniquement le statut HTTP.
4. Ouvrez la fonction AIP utilisatrice et vérifiez le modèle et la portée du locataire.
5. Consultez le journal d'audit et vérifiez l'association au bon compte et au bon projet.

> Une clé API de plateforme permet à un logiciel externe d'accéder aux API Cedge. Une clé de fournisseur permet à Cedge d'appeler un service de modèle. Ces identifiants ne sont pas interchangeables.

[Retour aux premiers pas](README.md)
