# Create an object type

**English** · [简体中文](../create-object-type.md) · [繁體中文（香港）](../zh-HK/create-object-type.md) · [Deutsch](../de-DE/create-object-type.md) · [Français](../fr-FR/create-object-type.md)

An object type describes a business entity such as a vessel, port, work order, or customer. The object type defines structure and governance; each business record is an object instance of that type.

## Prerequisites

- Open the target project and confirm that you have ontology edit permission.
- Choose a stable, non-null primary key that uniquely identifies each record.
- If objects will be generated from existing data, prepare the dataset or data source and verify its field types.

## Steps

1. Open **Ontology Manager** from the application menu and confirm the target project in the upper-left corner.
2. Select **New → Object type**.
3. Choose a backing option:
   - **Continue without selecting a data source** to define the object first and add mappings later.
   - **Use an existing dataset or data source** to infer properties from existing fields.
4. When continuing without a source, select where the permissions dataset should be created. Otherwise, select the correct existing source and verify its origin.

![Choose an object type data source](../images/create-object-03-source.png)

5. Configure metadata:
   - **Name**: singular display name.
   - **Plural name**: label used in lists and summaries.
   - **API name**: stable identifier used by code and integrations; avoid changing it after publication.
   - **Lifecycle status and visibility**: follow project governance policy.
6. Review properties and data types, then define:
   - **Primary key**: uniquely identifies the object and must not be a frequently changing display name.
   - **Title**: the main label used in search, lists, and relationship graphs.
   - Remaining properties: assign the correct string, number, date/time, or other type.

![Configure the primary key, title, and properties](../images/create-object-05-properties.png)

7. Define actions and the save location when needed, review the summary, and select **Create object type**.
8. Run validation on the object type overview. Publish only after confirming data mappings and security policies.

## Verify the result

- Validation has no blocking errors.
- Primary-key values are unique and non-null.
- The title lets business users identify an object.
- Data mappings and object- and property-level permissions match project policy.
- Expected object instances can be read through Object Explorer or the API.

> An object type is not a business record. Object instances are normally written through data mappings, actions, or governed APIs.

[Back to guided tutorials](README.md)
