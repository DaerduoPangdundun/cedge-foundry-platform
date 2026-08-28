import type {
  PipelineLocalFilePreview,
  PipelineLocalUploadRecord
} from "../core/pipelineTypes";

const TUTORIAL_ROOT = "/Ontologize Public-33fd9b/[Gena] Palantir Learning Project/Deep Dive: Building Your First Pipeline";
const TUTORIAL_CREATED_AT = "2025-08-27T14:22:00.000Z";
const IMAGE_TABLE_TUTORIAL_ROOT = "/Ontologize Public-33fd9b/[Gena] Palantir Learning Project/Extracting a Table from an Image";

const imageTableTutorialOcrBlocks: Array<Record<string, unknown>> = [
  {
    block_index: 0,
    block_id: "image-table-text-0",
    block_type: "Text",
    content: "Table 1: Salt Concentration and Light Transmittance",
    bounding_box: { x1: 195.97, y1: 337.12, x2: 973.45, y2: 344.28 },
    languages: ["eng"],
    confidence: 0.6077577471733093
  },
  {
    block_index: 1,
    block_id: "image-table-table-1",
    block_type: "Table",
    content: "<table><thead><tr><th rowspan=\"2\">Salt Concentration (%)</th><th colspan=\"5\">Transmittance (%)</th></tr><tr><th>Trial #1</th><th>Trial #2</th><th>Trial #3</th><th>Trial #4</th><th>Trial #5</th></tr></thead><tbody><tr><td>0</td><td>77.23</td><td>74.50</td><td>64.88</td><td>75.27</td><td>64.66</td></tr><tr><td>5</td><td>92.82</td><td>77.73</td><td>60.71</td><td>57.96</td><td>88.39</td></tr><tr><td>10</td><td>73.66</td><td>66.51</td><td>54.54</td><td>64.91</td><td>52.96</td></tr><tr><td>12</td><td>82.66</td><td>117.18</td><td>71.01</td><td>56.91</td><td>46.95</td></tr><tr><td>15</td><td>79.55</td><td>115.40</td><td>65.72</td><td>66.03</td><td>55.38</td></tr></tbody></table>",
    bounding_box: { x1: 412.2, y1: 420.02, x2: 914.4, y2: 760.1 },
    languages: ["eng"],
    confidence: 0.884833574295044
  }
];

function column(key: string, type: string, label = key) {
  return {
    key,
    label,
    type,
    origin: "Deep Dive: Building Your First Pipeline"
  };
}

function tabularPreview(
  datasetName: string,
  columns: PipelineLocalFilePreview["columns"],
  rows: string[][]
): PipelineLocalFilePreview {
  return {
    kind: "tabular",
    fileName: datasetName,
    sizeBytes: Math.max(1024, Math.round(rows.length * Math.max(1, columns.length) * 96)),
    columns,
    rows,
    rowCount: Math.max(rows.length, 50),
    datasetName,
    datasetReference: {
      datasetId: datasetName,
      name: datasetName,
      path: `${TUTORIAL_ROOT}/${datasetName}`,
      sourceId: `deep-dive.${datasetName}`
    }
  };
}

function unstructuredPreview(datasetName: string): PipelineLocalFilePreview {
  return {
    kind: "unstructured",
    fileName: datasetName,
    sizeBytes: 0,
    columns: [],
    rows: [],
    rowCount: 0,
    datasetName,
    datasetReference: {
      datasetId: datasetName,
      name: datasetName,
      path: `${TUTORIAL_ROOT}/${datasetName}`,
      sourceId: `deep-dive.${datasetName}`
    }
  };
}

function uploadRecord(resourceId: string, resourceName: string, preview: PipelineLocalFilePreview): PipelineLocalUploadRecord {
  return {
    resourceId,
    resourceName,
    uploadedAt: TUTORIAL_CREATED_AT,
    sourceDataset: preview.datasetReference,
    files: [preview]
  };
}

export function foundryTutorialImageTableUploadRecords(): PipelineLocalUploadRecord[] {
  const datasetName = "scientific_data_table_image";
  return [
    uploadRecord(
      "image-table-scientific-data",
      "scientific data table image",
      {
        kind: "unstructured",
        fileName: "making-scientific-data-tables.png",
        mimeType: "image/png",
        sizeBytes: 438_272,
        columns: [],
        rows: [],
        rowCount: 1,
        datasetName,
        ocrBlocks: imageTableTutorialOcrBlocks,
        datasetReference: {
          datasetId: datasetName,
          name: datasetName,
          path: `${IMAGE_TABLE_TUTORIAL_ROOT}/making-scientific-data-tables.png`,
          sourceId: `image-table.${datasetName}`
        }
      }
    )
  ];
}

export function foundryTutorialUploadRecords(): PipelineLocalUploadRecord[] {
  return [
    uploadRecord(
      "deep-dive-transactions",
      "transactions",
      unstructuredPreview("transactions")
    ),
    uploadRecord(
      "deep-dive-products",
      "products",
      tabularPreview("products", [
        column("product_name", "String"),
        column("category", "String"),
        column("price", "String"),
        column("variation_id", "String"),
        column("product_id", "String")
      ], [
        ["Intelligent Concrete Towels", "Kids", "987.00", "42753d31-d713-48b8-a2fd-00ff66c3", "e38dc87f-d29f-46be-8502-c0984c"],
        ["Luxurious Wooden Mouse", "Music", "493.00", "5e0dc80b-3e26-4d08-b48a-872b1f", "8482d75c-1763-4bd1-9a5b-88b166"],
        ["Oriental Fresh Sausages", "Shoes", "383.00", "f8061c63-3d89-4c44-bf5f-be6ae6", "330db213-a83e-4a7c-bd31-e6150a"],
        ["Awesome Bronze Towels", "Home", "385.00", "89a7e698-d893-43fd-9911-736c33", "640a12fe-b227-4bfd-b6da-89e3dc"],
        ["Luxurious Wooden Mouse", "Health", "526.00", "9484fe26-72a4-406b-aca7-2e6b48", "8482d75c-1763-4bd1-9a5b-88b166"],
        ["Luxurious Wooden Mouse", "Toys", "418.00", "e77922c2-193c-4008-940b-583680", "8482d75c-1763-4bd1-9a5b-88b166"],
        ["Awesome Concrete Sausages", "Home", "872.00", "bf8ee54e-96db-4986-ba94-245059", "325f86d2-c8f2-40e7-bd78-af508b"],
        ["Fantastic Rubber Cheese", "Industrial", "304.00", "5b2cb5e7-2eee-445d-bbdb-ddbbe9", "f7b62b33-2d3e-4d5b-970f-084608"],
        ["Intelligent Soft Table", "Jewelry", "432.00", "71416345-2b19-4b7e-b8c7-64aedd", "20406985-6488-413c-a4d9-d7cc3f"],
        ["Fantastic Rubber Cheese", "Baby", "631.00", "2d9b8e24-6161-4835-9701-4b9e0c", "f7b62b33-2d3e-4d5b-970f-084608"],
        ["Oriental Fresh Sausages", "Sports", "351.00", "4d28ff4c-4818-4d89-b92d-2d0a38", "330db213-a83e-4a7c-bd31-e6150a"],
        ["Small Rubber Shoes", "Beauty", "564.00", "b020fccb-ecfd-492c-b53a-0233c", "86ad5a9c-c728-451d-b2d7-88f6f1"]
      ])
    ),
    uploadRecord(
      "deep-dive-customers",
      "customers",
      tabularPreview("customers", [
        column("customer_id", "String"),
        column("customer_name", "String"),
        column("segment", "String"),
        column("city", "String"),
        column("state", "String"),
        column("signup_date", "Date")
      ], [
        ["C-1001", "Gena Coblentz", "Retail", "Chicago", "IL", "2025-08-27"],
        ["C-1002", "Avery Stone", "Wholesale", "Austin", "TX", "2025-08-28"],
        ["C-1003", "Mika Zhao", "Retail", "Seattle", "WA", "2025-08-29"]
      ])
    )
  ];
}
