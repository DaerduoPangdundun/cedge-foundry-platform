import { productBrand } from "../../branding/brandConfig";

export const MARKETING_PRODUCT_NAME = productBrand.productName;
export const MARKETING_PRODUCT_SHORT_NAME = productBrand.productShortName;
export const MARKETING_PRODUCT_HOME_HREF = productBrand.homepageHref;
export const MARKETING_PRODUCT_MARK = productBrand.marketingMark ?? productBrand.shellMark;
export const MARKETING_PRODUCT_SHOW_SHORT_NAME = productBrand.showMarketingProductShortName !== false;
