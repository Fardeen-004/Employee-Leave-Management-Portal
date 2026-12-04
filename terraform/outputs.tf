output "vm_public_ip" {
  description = "Public IPv4 address of the ITTechGenie leave portal VM."
  value       = azurerm_public_ip.portal.ip_address
}