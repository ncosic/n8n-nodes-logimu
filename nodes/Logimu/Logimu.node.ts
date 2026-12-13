import {
	NodeApiError,
	NodeConnectionTypes,
	sleep,
	type DeclarativeRestApiSettings,
	type IDataObject,
	type IExecutePaginationFunctions,
	type INodeExecutionData,
	type INodeProperties,
	type INodePropertyOptions,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
} from 'n8n-workflow';

const amazonMarketplaces: INodePropertyOptions[] = [
	{ name: 'Amazon Australia', value: 'au' },
	{ name: 'Amazon Brazil', value: 'br' },
	{ name: 'Amazon Canada', value: 'ca' },
	{ name: 'Amazon France', value: 'fr' },
	{ name: 'Amazon Germany', value: 'de' },
	{ name: 'Amazon Italy', value: 'it' },
	{ name: 'Amazon Japan', value: 'jp' },
	{ name: 'Amazon Mexico', value: 'mx' },
	{ name: 'Amazon Spain', value: 'es' },
	{ name: 'Amazon UK', value: 'uk' },
	{ name: 'Amazon US', value: 'us' },
];

const allMarketplaces: INodePropertyOptions[] = [
	...amazonMarketplaces,
	{ name: 'Walmart US', value: 'walmart' },
];

function marketplace(
	resource: string,
	operations: string[],
	options: INodePropertyOptions[],
): INodeProperties {
	return {
		displayName: 'Marketplace',
		name: 'country',
		type: 'options',
		options,
		default: 'us',
		description: 'The marketplace to read',
		displayOptions: { show: { resource: [resource], operation: operations } },
		routing: { send: { type: 'query', property: 'country' } },
	};
}

// Live search pages: the API serves one results page per call (page 1 to 10) and bills every page it reads,
// so the node asks for the next page only while it still needs results and the marketplace has more.
const LIVE_SEARCH_MAX_PAGES = 10;
const LIVE_SEARCH_RETRIES = 2;

async function paginateLiveSearch(
	this: IExecutePaginationFunctions,
	requestOptions: DeclarativeRestApiSettings.ResultOptions,
): Promise<INodeExecutionData[]> {
	const returnAll = this.getNodeParameter('returnAll', false) as boolean;
	const limit = returnAll ? Infinity : (this.getNodeParameter('limit', 50) as number);
	const results: INodeExecutionData[] = [];

	for (let page = 1; page <= LIVE_SEARCH_MAX_PAGES; page++) {
		const pageRequest: DeclarativeRestApiSettings.ResultOptions = {
			...requestOptions,
			options: { ...requestOptions.options, qs: { ...requestOptions.options.qs, page } },
		};
		const body = await requestLiveSearchPage.call(this, pageRequest);
		const pageResults = Array.isArray(body.search_results)
			? (body.search_results as IDataObject[])
			: [];
		// The marketplace numbers each page from 1. Number the results across pages, as the API's own multi-page
		// reads do, and say which page each came from.
		for (const result of pageResults) {
			results.push({ json: { ...result, position: results.length + 1, page } });
			if (results.length >= limit) return results;
		}

		// Amazon answers has_next; Walmart answers its last page number (max_page).
		const pagination = (body.pagination ?? {}) as IDataObject;
		const lastPage = Number(pagination.max_page ?? pagination.total_pages) || 0;
		const hasNext =
			typeof pagination.has_next === 'boolean' ? pagination.has_next : lastPage > page;
		if (pageResults.length === 0 || !hasNext) break;
	}
	return results;
}

// A busy live-search slot (503) and a blocked read (502) are not billed and are worth one more try, so a
// failure on a later page does not throw away the pages already paid for.
async function requestLiveSearchPage(
	this: IExecutePaginationFunctions,
	pageRequest: DeclarativeRestApiSettings.ResultOptions,
): Promise<IDataObject> {
	for (let attempt = 0; ; attempt++) {
		try {
			const [response] = await this.makeRoutingRequest(pageRequest);
			return (response?.json ?? {}) as IDataObject;
		} catch (error) {
			const httpCode = String((error as { httpCode?: unknown }).httpCode ?? '');
			if (attempt >= LIVE_SEARCH_RETRIES || (httpCode !== '502' && httpCode !== '503')) {
				// The request helper already raises a NodeApiError; wrapping it again hands back the same error.
				throw new NodeApiError(this.getNode(), error as JsonObject);
			}
			await sleep(httpCode === '503' ? 10000 : 15000);
		}
	}
}

const productFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['product'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				action: 'Get a product by ASIN',
				description:
					'The product record: price, buy box, every observed seller, sales rank, page content and the price, rank and buy-box history',
				routing: { request: { method: 'GET', url: '/v1/product' } },
			},
			{
				name: 'Get by Barcode',
				value: 'getByBarcode',
				action: 'Get a product by barcode',
				description: 'The same record found by UPC, EAN, GTIN or ISBN-13',
				routing: { request: { method: 'GET', url: '/v1/product' } },
			},
			{
				name: 'Get History',
				value: 'getHistory',
				action: 'Get the price and rank history of a product',
				description:
					'The stored price, sales rank, seller and rating series alone, without the snapshot',
				routing: {
					request: { method: 'GET', url: '/v1/product', qs: { history_only: 'true' } },
				},
			},
		],
		default: 'get',
	},
	{
		displayName: 'ASIN',
		name: 'asin',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'B07YYJRXQR',
		description: "The product's ASIN, or its Walmart item ID on Walmart US",
		displayOptions: { show: { resource: ['product'], operation: ['get', 'getHistory'] } },
		routing: { send: { type: 'query', property: 'asin' } },
	},
	{
		displayName: 'Barcode',
		name: 'gtin',
		type: 'string',
		required: true,
		default: '',
		placeholder: '619659177201',
		description:
			'UPC, EAN, GTIN or ISBN-13. Other listings that carry the barcode come back in gtin_matches.',
		displayOptions: { show: { resource: ['product'], operation: ['getByBarcode'] } },
		routing: { send: { type: 'query', property: 'gtin' } },
	},
	marketplace('product', ['get', 'getByBarcode', 'getHistory'], allMarketplaces),
	{
		displayName: 'Read Mode',
		name: 'mode',
		type: 'options',
		options: [
			{
				name: 'Read If Not Held',
				value: 'auto',
				description:
					'The stored record, or the product page read from the marketplace when Logimu holds nothing',
			},
			{
				name: 'Read the Page Now',
				value: 'live',
				description: 'The product page read from the marketplace now, with the stored history',
			},
			{
				name: 'Stored Record',
				value: 'cache',
				description: 'What Logimu holds, with the time each part was read',
			},
		],
		default: 'cache',
		description:
			'Where the answer comes from. Each choice is billed at its own price; see the API docs.',
		displayOptions: { show: { resource: ['product'], operation: ['get', 'getByBarcode'] } },
		routing: { send: { type: 'query', property: 'mode' } },
	},
];

const searchFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['search'] } },
		options: [
			{
				name: 'Live Results Page',
				value: 'livePage',
				action: 'Read a marketplace search page',
				description:
					"The marketplace's own search results for a query, read now, one item per result. The node reads as many pages as it needs.",
				routing: {
					request: { method: 'GET', url: '/v1/serp' },
					send: { paginate: true },
					operations: { pagination: paginateLiveSearch },
				},
			},
			{
				name: 'Ranked Shortlist',
				value: 'ranked',
				action: 'Search products',
				description: 'A ranked, grouped shortlist of products from stored data',
				routing: { request: { method: 'GET', url: '/v1/shopping' } },
			},
		],
		default: 'ranked',
	},
	{
		displayName: 'Query',
		name: 'q',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'coffee maker',
		description: 'What to search for: words, a model number, an ASIN or a barcode',
		displayOptions: { show: { resource: ['search'] } },
		routing: { send: { type: 'query', property: 'q' } },
	},
	marketplace('search', ['ranked', 'livePage'], allMarketplaces),
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: { show: { resource: ['search'], operation: ['livePage'] } },
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: { show: { resource: ['search'], operation: ['livePage'], returnAll: [false] } },
	},
	{
		displayName:
			'Each results page read costs 1 credit (2 on Walmart US). A page holds about 16 to 48 results; Return All reads at most 10 pages.',
		name: 'livePageCostNotice',
		type: 'notice',
		default: '',
		displayOptions: { show: { resource: ['search'], operation: ['livePage'] } },
	},
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['search'], operation: ['ranked'] } },
		options: [
			{
				displayName: 'Brand',
				name: 'brand',
				type: 'string',
				default: '',
				routing: { send: { type: 'query', property: 'brand' } },
			},
			{
				displayName: 'In Stock Only',
				name: 'in_stock',
				type: 'boolean',
				default: true,
				routing: { send: { type: 'query', property: 'in_stock' } },
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				description: 'Max number of results to return',
				routing: { send: { type: 'query', property: 'limit' } },
			},
			{
				displayName: 'Max Price',
				name: 'max_price',
				type: 'number',
				default: 100,
				routing: { send: { type: 'query', property: 'max_price' } },
			},
			{
				displayName: 'Min Price',
				name: 'min_price',
				type: 'number',
				default: 10,
				routing: { send: { type: 'query', property: 'min_price' } },
			},
		],
	},
];

const offerFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['offer'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many offers on a listing',
				description:
					"Every offer on the listing's offers page now: seller, price, condition, buy box, FBA or FBM, delivery",
				routing: { request: { method: 'GET', url: '/v1/offers' } },
			},
		],
		default: 'getAll',
	},
	{
		displayName: 'ASIN',
		name: 'asin',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'B07YYJRXQR',
		displayOptions: { show: { resource: ['offer'] } },
		routing: { send: { type: 'query', property: 'asin' } },
	},
	marketplace('offer', ['getAll'], amazonMarketplaces),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['offer'] } },
		options: [
			{
				displayName: 'Include Used',
				name: 'include_used',
				type: 'boolean',
				default: false,
				description: 'Whether to include used and renewed offers',
				routing: { send: { type: 'query', property: 'include_used' } },
			},
			{
				displayName: 'US ZIP Code',
				name: 'zip',
				type: 'string',
				default: '',
				description:
					'Read the offers page as a shopper at this US ZIP code sees it (Amazon US only)',
				routing: { send: { type: 'query', property: 'zip' } },
			},
		],
	},
];

const bestSellerFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['bestSeller'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many best sellers',
				description: 'The top 100 of a Best Sellers category, or the top-level categories',
				routing: { request: { method: 'GET', url: '/v1/bestsellers' } },
			},
		],
		default: 'getAll',
	},
	marketplace('bestSeller', ['getAll'], amazonMarketplaces),
	{
		displayName: 'Category URL',
		name: 'url',
		type: 'string',
		default: '',
		placeholder: 'https://www.amazon.com/Best-Sellers-Electronics/zgbs/electronics',
		description: 'A Best Sellers category page. Leave empty for the list of top-level categories.',
		displayOptions: { show: { resource: ['bestSeller'] } },
		routing: { send: { type: 'query', property: 'url' } },
	},
];

const dealFields: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['deal'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				action: 'Get many deals',
				description: "Amazon's Today's Deals page, filtered as Amazon filters it",
				routing: { request: { method: 'GET', url: '/v1/deals' } },
			},
		],
		default: 'getAll',
	},
	marketplace('deal', ['getAll'], amazonMarketplaces),
	{
		displayName: 'Additional Fields',
		name: 'additionalFields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: { show: { resource: ['deal'] } },
		options: [
			{
				displayName: 'Brand',
				name: 'brand',
				type: 'string',
				default: '',
				routing: { send: { type: 'query', property: 'brand' } },
			},
			{
				displayName: 'Max Price',
				name: 'max_price',
				type: 'number',
				default: 100,
				routing: { send: { type: 'query', property: 'max_price' } },
			},
			{
				displayName: 'Min Discount (%)',
				name: 'min_discount',
				type: 'number',
				default: 20,
				routing: { send: { type: 'query', property: 'min_discount' } },
			},
			{
				displayName: 'Prime Exclusive Only',
				name: 'prime_exclusive',
				type: 'boolean',
				default: false,
				routing: { send: { type: 'query', property: 'prime_exclusive' } },
			},
		],
	},
];

export class Logimu implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Logimu',
		name: 'logimu',
		icon: { light: 'file:../../icons/logimu.svg', dark: 'file:../../icons/logimu.dark.svg' },
		group: ['input'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Amazon and Walmart product data: price, sellers, sales rank and history by ASIN or barcode, product search, offers, Best Sellers and deals',
		defaults: {
			name: 'Logimu',
		},
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'logimuApi',
				required: true,
			},
		],
		requestDefaults: {
			baseURL: '={{$credentials.baseUrl}}',
			headers: {
				Accept: 'application/json',
			},
		},
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Best Seller', value: 'bestSeller' },
					{ name: 'Deal', value: 'deal' },
					{ name: 'Offer', value: 'offer' },
					{ name: 'Product', value: 'product' },
					{ name: 'Search', value: 'search' },
				],
				default: 'product',
			},
			...productFields,
			...searchFields,
			...offerFields,
			...bestSellerFields,
			...dealFields,
		],
	};
}
