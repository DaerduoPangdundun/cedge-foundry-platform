# Créer un type d'objet

[English](../en-US/create-object-type.md) · [简体中文](../create-object-type.md) · [繁體中文（香港）](../zh-HK/create-object-type.md) · [Deutsch](../de-DE/create-object-type.md) · **Français**

Un type d'objet décrit une entité métier telle qu'un navire, un port, un ordre de travail ou un client. Le type définit la structure et la gouvernance ; chaque enregistrement concret est une instance de ce type.

## Prérequis

- Ouvrez le projet cible et vérifiez votre droit de modifier l'ontologie.
- Choisissez une clé primaire stable, non nulle et unique pour chaque enregistrement.
- Pour générer les objets depuis des données existantes, préparez le jeu ou la source de données et vérifiez les types de champs.

## Étapes

1. Ouvrez **Gestionnaire d'ontologie** depuis le menu des applications et vérifiez le projet affiché en haut à gauche.
2. Sélectionnez **Nouveau → Type d'objet**.
3. Choisissez le mode de support :
   - **Continuer sans sélectionner de source** pour définir d'abord la structure et ajouter les correspondances ensuite.
   - **Utiliser un jeu ou une source de données existante** pour déduire les propriétés des champs présents.
4. Sans source existante, choisissez l'emplacement du jeu de données de permissions. Sinon, sélectionnez la bonne source et vérifiez son origine.

![Choisir la source de données du type d'objet](../images/create-object-03-source.png)

5. Configurez les métadonnées :
   - **Nom** : nom singulier affiché dans l'interface.
   - **Nom pluriel** : libellé utilisé dans les listes et synthèses.
   - **Nom d'API** : identifiant stable pour le code et les intégrations ; évitez de le modifier après publication.
   - **État du cycle de vie et visibilité** : selon la gouvernance du projet.
6. Vérifiez les propriétés et types de données, puis définissez :
   - **Clé primaire** : identifie l'objet de façon unique ; n'utilisez pas un nom d'affichage fréquemment modifié.
   - **Titre** : libellé principal utilisé dans la recherche, les listes et les graphes de relations.
   - Autres propriétés : attribuez le bon type chaîne, nombre, date/heure ou autre.

![Configurer la clé primaire, le titre et les propriétés](../images/create-object-05-properties.png)

7. Définissez au besoin les actions et l'emplacement, vérifiez le récapitulatif, puis sélectionnez **Créer le type d'objet**.
8. Lancez la validation depuis la vue d'ensemble. Ne publiez qu'après vérification des correspondances et politiques de sécurité.

## Vérifier le résultat

- La validation ne contient aucune erreur bloquante.
- Les clés primaires sont uniques et non nulles.
- Le titre permet aux utilisateurs métier de reconnaître l'objet.
- Les correspondances et les droits au niveau de l'objet et des propriétés respectent la politique du projet.
- Les instances attendues sont lisibles dans l'Explorateur d'objets ou via l'API.

> Un type d'objet n'est pas un enregistrement métier. Les instances sont normalement écrites par des correspondances, des actions ou des API gouvernées.

[Retour aux premiers pas](README.md)
