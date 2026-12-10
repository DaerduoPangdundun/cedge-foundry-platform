// Clang can emit calls to these routines when lowering POD copies and initialization.
extern "C" void* memcpy(void* destination, const void* source, __SIZE_TYPE__ size) {
    auto* output = static_cast<volatile unsigned char*>(destination);
    const auto* input = static_cast<const unsigned char*>(source);
    for (__SIZE_TYPE__ i = 0; i < size; ++i) output[i] = input[i];
    return destination;
}

extern "C" void* memset(void* destination, int value, __SIZE_TYPE__ size) {
    auto* output = static_cast<volatile unsigned char*>(destination);
    for (__SIZE_TYPE__ i = 0; i < size; ++i) output[i] = static_cast<unsigned char>(value);
    return destination;
}
